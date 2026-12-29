import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type Href, Stack, useRouter } from 'expo-router';
import type { DrillRoundResult } from '@syq/shared';
import { api } from '../../../lib/api';
import { errorMessage } from '../../../lib/error-message';
import { unlockHint } from '../../../lib/unlock-hint';
import { useDrillStore } from '../../../store/drill';

const seconds = (ms: number): string => (ms / 1000).toFixed(1);

export default function DrillResult() {
  const router = useRouter();
  // Captured once: the next round replaces the store while this screen is still mounted.
  const [finished] = useState(() => useDrillStore.getState().finished);
  const [result, setResult] = useState<DrillRoundResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = useCallback(async () => {
    if (!finished) return;
    setError(null);
    try {
      setResult(await api.submitDrillRound(finished.round.id, finished.answers));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [finished]);

  useEffect(() => {
    void submit();
  }, [submit]);

  const toMap = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/math/drill' as Href);
  };

  const mapLink = (
    <Pressable style={styles.link} onPress={toMap}>
      <Text style={styles.linkText}>回地图</Text>
    </Pressable>
  );

  const isNewLevel = finished && result && result.nextLevelId !== finished.round.levelId;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '本轮结果', headerLargeTitle: false }} />

      {!finished ? <Text style={styles.line}>这一轮已经结束啦。</Text> : null}
      {finished && !result && !error ? <ActivityIndicator /> : null}
      {error ? (
        <>
          <Text style={styles.error}>成绩还没保存：{error}</Text>
          <Pressable style={styles.button} onPress={() => void submit()}>
            <Text style={styles.buttonText}>重新保存</Text>
          </Pressable>
        </>
      ) : null}

      {finished && result ? (
        <>
          <Text style={styles.stars}>
            {'★'.repeat(result.stars)}
            {'☆'.repeat(3 - result.stars)}
          </Text>
          <Text style={styles.headline}>今天的挑战完成啦！</Text>
          {result.unlockedLevelId ? <Text style={styles.unlocked}>🏆 解锁了新的关卡！</Text> : null}

          <View style={styles.card}>
            <Text style={styles.line}>
              答对 {result.correct} / {result.total} 题（{Math.round((result.correct / result.total) * 100)}%）
            </Text>
            {result.hinted > 0 ? <Text style={styles.line}>其中提示后会 {result.hinted} 题</Text> : null}
            <Text style={styles.line}>总用时 {seconds(result.durationMs)} 秒</Text>
            <Text style={styles.line}>错题 {result.wrong.length} 道</Text>
            {result.speed ? (
              <Text style={styles.line}>
                这次每题约 {seconds(result.speed.roundMedianMs)} 秒，以前约{' '}
                {seconds(result.speed.previousMedianMs)} 秒
                {result.speed.roundMedianMs < result.speed.previousMedianMs ? '，更快啦！' : ''}
              </Text>
            ) : null}
          </View>

          {!result.unlockedLevelId && result.correctToUnlock !== undefined ? (
            <Text style={styles.nextGoal}>再来一轮，{unlockHint(result.correctToUnlock)}啦！</Text>
          ) : null}

          {result.wrong.length > 0 ? (
            <View style={styles.card}>
              <Text style={styles.line}>这些题以后再练一练：</Text>
              {result.wrong.map((q) => (
                <Text key={q.id} style={styles.wrong}>
                  {q.prompt.replace('□', String(q.answer))}
                </Text>
              ))}
            </View>
          ) : null}

          <Pressable
            style={styles.button}
            onPress={() =>
              router.replace(
                (isNewLevel
                  ? `/math/drill/learn/${result.nextLevelId}`
                  : `/math/drill/play?levelId=${result.nextLevelId}`) as Href,
              )
            }
          >
            <Text style={styles.buttonText}>{isNewLevel ? '去下一关' : '再练一次'}</Text>
          </Pressable>
        </>
      ) : null}

      {mapLink}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, gap: 14, width: '100%', maxWidth: 520, alignSelf: 'center' },
  stars: { fontSize: 56, color: '#f59e0b', textAlign: 'center' },
  headline: { fontSize: 24, fontWeight: '700', textAlign: 'center' },
  unlocked: { fontSize: 20, fontWeight: '700', color: '#16a34a', textAlign: 'center' },
  nextGoal: { fontSize: 18, fontWeight: '600', color: '#92400e', textAlign: 'center' },
  card: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 14, padding: 14, gap: 6 },
  line: { fontSize: 18, color: '#222' },
  wrong: { fontSize: 24, fontWeight: '600' },
  button: { backgroundColor: '#f59e0b', borderRadius: 14, padding: 16, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontSize: 17, color: '#2563eb' },
  error: { fontSize: 15, color: '#dc2626' },
});
