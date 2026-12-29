import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { type Href, Stack, useFocusEffect, useRouter } from 'expo-router';
import type { DrillLevelProgress, DrillProgress } from '@syq/shared';
import { api } from '../../../lib/api';
import { errorMessage } from '../../../lib/error-message';
import { unlockHint } from '../../../lib/unlock-hint';
import { useStudentStore } from '../../../store/student';

const TIER_COLORS = ['#fef3c7', '#dcfce7', '#dbeafe', '#fce7f3'];

export default function DrillMap() {
  const router = useRouter();
  const student = useStudentStore((s) => s.student);
  const [progress, setProgress] = useState<DrillProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [parentPick, setParentPick] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Alert.alert is a no-op on web, so the reset is confirmed inline.
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!student) return;
      setError(null);
      api
        .drillProgress(student.id)
        .then((data) => {
          if (active) setProgress(data);
        })
        .catch((e: unknown) => {
          if (active) setError(errorMessage(e));
        });
      return () => {
        active = false;
      };
    }, [student, attempt]),
  );

  if (!student) return null;

  const toggleParentPick = (on: boolean) => {
    setParentPick(on);
    setConfirmingReset(false);
    setResetError(null);
  };

  const reset = async () => {
    setResetting(true);
    setResetError(null);
    try {
      setProgress(await api.resetDrill(student.id));
      // Back to the child's view, so the locked map shows the reset took effect.
      toggleParentPick(false);
    } catch (e) {
      setResetError(errorMessage(e));
    } finally {
      setResetting(false);
    }
  };

  // A level never played starts with its technique page.
  const open = (level: DrillLevelProgress) =>
    router.push(
      (level.roundsPlayed === 0 ? `/math/drill/learn/${level.id}` : `/math/drill/play?levelId=${level.id}`) as Href,
    );

  const today = progress?.levels.find((l) => l.id === progress.recommendedLevelId);
  const tiers = [...new Set(progress?.levels.map((l) => l.tier) ?? [])];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '速算训练营' }} />

      {error ? (
        <Pressable onPress={() => setAttempt((n) => n + 1)}>
          <Text style={styles.error}>{error}（点一下重试）</Text>
        </Pressable>
      ) : null}
      {!progress && !error ? <ActivityIndicator /> : null}

      {progress && today ? (
        <>
          <View style={styles.header}>
            <Text style={styles.avatar}>🦉</Text>
            <View style={styles.headerText}>
              <Text style={styles.name}>
                {student.name} · {today.tierName}
              </Text>
              <Text style={styles.sub}>今天也来练一练吧！</Text>
            </View>
            <Text style={styles.total}>⭐ {progress.totalStars}</Text>
          </View>

          <Pressable style={styles.today} onPress={() => open(today)}>
            <Text style={styles.todayText}>今日练习</Text>
            <Text style={styles.todaySub}>{today.name}</Text>
          </Pressable>

          <Pressable
            style={[styles.review, progress.reviewCount === 0 && styles.off]}
            disabled={progress.reviewCount === 0}
            onPress={() => router.push('/math/drill/play?mode=review' as Href)}
          >
            <Text style={styles.reviewText}>
              {progress.reviewCount === 0 ? '没有要复习的题，太棒了！' : `错题复习（${progress.reviewCount}）`}
            </Text>
          </Pressable>

          <View style={styles.parent}>
            <Text style={styles.sub}>家长选关（提前练习不会解锁后面的关卡）</Text>
            <Switch value={parentPick} onValueChange={toggleParentPick} />
          </View>

          {parentPick ? (
            confirmingReset ? (
              <View style={styles.confirmBox}>
                <Text style={styles.sub}>星星和解锁会从第一关重新开始，错题会保留。确定吗？</Text>
                <View style={styles.confirmRow}>
                  <Pressable style={styles.action} disabled={resetting} onPress={() => void reset()}>
                    <Text style={styles.danger}>{resetting ? '正在重置…' : '确认重新开始'}</Text>
                  </Pressable>
                  <Pressable style={styles.action} disabled={resetting} onPress={() => setConfirmingReset(false)}>
                    <Text style={styles.cancel}>取消</Text>
                  </Pressable>
                </View>
                {resetError ? <Text style={styles.error}>{resetError}</Text> : null}
              </View>
            ) : (
              <Pressable style={styles.action} onPress={() => setConfirmingReset(true)}>
                <Text style={styles.danger}>从第一关重新开始</Text>
              </Pressable>
            )
          ) : null}

          {tiers.map((tier) => {
            const levels = progress.levels.filter((l) => l.tier === tier);
            return (
              <View key={tier} style={[styles.tier, { backgroundColor: TIER_COLORS[(tier - 1) % TIER_COLORS.length] }]}>
                <Text style={styles.tierName}>
                  L{tier} {levels[0]!.tierName}
                  {levels[0]!.isExtension ? '（拓展）' : ''}
                </Text>
                {levels.map((level) => {
                  const locked = !level.isUnlocked && !parentPick;
                  return (
                    <View key={level.id} style={styles.levelBlock}>
                      <View style={[styles.level, locked && styles.off]}>
                        <Pressable style={styles.levelMain} disabled={locked} onPress={() => open(level)}>
                          <Text style={styles.levelName}>
                            {locked ? '🔒 ' : level.isPassed ? '🏆 ' : ''}
                            {level.name}
                          </Text>
                          <Text style={styles.stars}>
                            {'★'.repeat(level.bestStars)}
                            {'☆'.repeat(3 - level.bestStars)}
                          </Text>
                        </Pressable>
                        {!locked && level.roundsPlayed > 0 ? (
                          <Pressable
                            style={styles.lesson}
                            onPress={() => router.push(`/math/drill/learn/${level.id}` as Href)}
                          >
                            <Text style={styles.lessonText}>看讲解</Text>
                          </Pressable>
                        ) : null}
                      </View>
                      {level.id === progress.recommendedLevelId && progress.correctToUnlock !== undefined ? (
                        <Text style={styles.sub}>{unlockHint(progress.correctToUnlock)}</Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            );
          })}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, gap: 14, width: '100%', maxWidth: 640, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { fontSize: 40 },
  headerText: { flex: 1 },
  name: { fontSize: 20, fontWeight: '700' },
  sub: { fontSize: 14, color: '#555' },
  total: { fontSize: 22, fontWeight: '700' },
  today: { backgroundColor: '#f59e0b', borderRadius: 16, padding: 18, alignItems: 'center' },
  todayText: { color: '#fff', fontSize: 24, fontWeight: '700' },
  todaySub: { color: '#fff', fontSize: 15, marginTop: 2 },
  review: { borderWidth: 2, borderColor: '#f59e0b', borderRadius: 14, padding: 14, alignItems: 'center' },
  reviewText: { fontSize: 18, fontWeight: '600', color: '#92400e' },
  tier: { borderRadius: 16, padding: 14, gap: 10 },
  tierName: { fontSize: 18, fontWeight: '700' },
  levelBlock: { gap: 4 },
  level: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12 },
  levelMain: { flex: 1, minHeight: 56, paddingHorizontal: 14, justifyContent: 'center' },
  levelName: { fontSize: 18, fontWeight: '600' },
  stars: { fontSize: 18, color: '#f59e0b' },
  lesson: { minHeight: 56, paddingHorizontal: 14, justifyContent: 'center' },
  lessonText: { fontSize: 15, color: '#2563eb' },
  parent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  off: { opacity: 0.45 },
  confirmBox: { gap: 4 },
  confirmRow: { flexDirection: 'row', gap: 10 },
  action: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', alignSelf: 'flex-start' },
  danger: { fontSize: 15, color: '#dc2626', fontWeight: '600' },
  cancel: { fontSize: 15, color: '#2563eb' },
  error: { fontSize: 15, color: '#dc2626' },
});
