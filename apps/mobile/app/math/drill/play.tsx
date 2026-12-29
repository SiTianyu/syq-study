import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type Href, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { placeRetry, type DrillAnswer, type DrillQuestion, type DrillRound } from '@syq/shared';
import { NumberPad } from '../../../components/NumberPad';
import { StepBreakdown } from '../../../components/StepBreakdown';
import { api } from '../../../lib/api';
import { errorMessage } from '../../../lib/error-message';
import { useDrillStore } from '../../../store/drill';
import { useStudentStore } from '../../../store/student';

const PRAISE = ['太棒了！', '答对啦！', '你的心算越来越快了！', '继续保持！'];
const COMFORT = ['没关系，我们一起分析一下。', '换一种方法看看。', '一起看看怎么算。'];
const PRAISE_MS = 800;

export default function DrillPlay() {
  const router = useRouter();
  const { levelId, mode } = useLocalSearchParams<{ levelId?: string; mode?: string }>();
  const student = useStudentStore((s) => s.student);
  const finish = useDrillStore((s) => s.finish);

  const [round, setRound] = useState<DrillRound | null>(null);
  const [queue, setQueue] = useState<DrillQuestion[]>([]);
  const [answers, setAnswers] = useState<DrillAnswer[]>([]);
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState('');
  const [feedback, setFeedback] = useState<'right' | 'wrong' | null>(null);
  const [isHintOpen, setHintOpen] = useState(false);
  const [hintUsed, setHintUsed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Time on the question itself; reading the hint or the explanation is not counted.
  const shownAt = useRef(0);
  const hintOpenedAt = useRef(0);

  const load = useCallback(async () => {
    if (!student) return;
    setError(null);
    try {
      const next = await api.createDrillRound({
        studentId: student.id,
        mode: mode === 'review' ? 'review' : 'level',
        ...(levelId ? { levelId } : {}),
      });
      setRound(next);
      setQueue(next.questions);
      shownAt.current = Date.now();
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [student, levelId, mode]);

  useEffect(() => {
    void load();
  }, [load]);

  const advance = useCallback(() => {
    if (!round) return;
    if (index + 1 >= queue.length) {
      finish({ round, answers, asked: queue });
      router.replace('/math/drill/result' as Href);
      return;
    }
    setIndex(index + 1);
    setTyped('');
    setFeedback(null);
    setHintOpen(false);
    setHintUsed(false);
    shownAt.current = Date.now();
  }, [round, index, queue, answers, finish, router]);

  useEffect(() => {
    if (feedback !== 'right') return;
    const timer = setTimeout(advance, PRAISE_MS);
    return () => clearTimeout(timer);
  }, [feedback, advance]);

  const question = queue[index];

  if (!student) return null;

  const answer = (given: number | null) => {
    if (!question || feedback) return;
    const durationMs = Date.now() - shownAt.current;
    setAnswers((list) => [...list, { questionId: question.id, given, durationMs, hintUsed }]);
    if (given === question.answer) {
      setFeedback('right');
      return;
    }
    setQueue((q) => placeRetry(q, index));
    setFeedback('wrong');
  };

  const openHint = () => {
    setHintUsed(true);
    setHintOpen(true);
    hintOpenedAt.current = Date.now();
  };

  const closeHint = () => {
    shownAt.current += Date.now() - hintOpenedAt.current;
    setHintOpen(false);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen
        options={{ title: mode === 'review' ? '错题复习' : (round?.levelName ?? '闯关'), headerLargeTitle: false }}
      />

      {error ? (
        <>
          <Text style={styles.error}>{error}</Text>
          <Pressable style={styles.button} onPress={() => void load()}>
            <Text style={styles.buttonText}>再试一次</Text>
          </Pressable>
        </>
      ) : null}
      {!question && !error ? <ActivityIndicator /> : null}

      {question ? (
        <>
          <Text style={styles.count}>
            第 {index + 1} / {queue.length} 题
          </Text>
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${((index + 1) / queue.length) * 100}%` }]} />
          </View>

          <Text style={styles.equation} adjustsFontSizeToFit numberOfLines={1}>
            {question.prompt.replace('□', typed || '□')}
          </Text>

          {feedback === 'right' ? (
            <Text style={styles.praise}>⭐ {PRAISE[index % PRAISE.length]}</Text>
          ) : feedback === 'wrong' ? (
            <>
              <Text style={styles.comfort}>🦉 {COMFORT[index % COMFORT.length]}</Text>
              <StepBreakdown steps={question.steps} />
              <Pressable style={styles.button} onPress={advance}>
                <Text style={styles.buttonText}>知道了</Text>
              </Pressable>
            </>
          ) : isHintOpen ? (
            <>
              <Text style={styles.hint}>💡 {question.hint}</Text>
              <Pressable style={styles.button} onPress={closeHint}>
                <Text style={styles.buttonText}>继续答题</Text>
              </Pressable>
            </>
          ) : (
            <>
              <NumberPad value={typed} onChange={setTyped} onSubmit={() => answer(Number(typed))} />
              <View style={styles.actions}>
                <Pressable style={styles.action} onPress={openHint}>
                  <Text style={styles.actionText}>💡 提示</Text>
                </Pressable>
                <Pressable style={styles.action} onPress={() => answer(null)}>
                  <Text style={styles.actionText}>跳过</Text>
                </Pressable>
              </View>
            </>
          )}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, gap: 14, width: '100%', maxWidth: 520, alignSelf: 'center' },
  count: { fontSize: 15, color: '#555', textAlign: 'center' },
  track: { height: 10, borderRadius: 5, backgroundColor: '#f3f4f6', overflow: 'hidden' },
  bar: { height: 10, backgroundColor: '#f59e0b' },
  equation: { fontSize: 60, fontWeight: '700', textAlign: 'center', marginVertical: 12 },
  praise: { fontSize: 28, fontWeight: '700', color: '#16a34a', textAlign: 'center' },
  comfort: { fontSize: 19, color: '#222', textAlign: 'center' },
  hint: { fontSize: 22, lineHeight: 32, backgroundColor: '#fef9c3', borderRadius: 12, padding: 16 },
  actions: { flexDirection: 'row', gap: 12 },
  action: {
    flex: 1,
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#d1d5db',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { fontSize: 18, color: '#374151' },
  button: { backgroundColor: '#f59e0b', borderRadius: 14, padding: 16, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  error: { fontSize: 15, color: '#dc2626' },
});
