import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type Href, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { DrillLesson } from '@syq/shared';
import { NumberPad } from '../../../../components/NumberPad';
import { StepBreakdown } from '../../../../components/StepBreakdown';
import { api } from '../../../../lib/api';
import { errorMessage } from '../../../../lib/error-message';

export default function DrillLearn() {
  const router = useRouter();
  const { levelId } = useLocalSearchParams<{ levelId: string }>();
  const [lesson, setLesson] = useState<DrillLesson | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(0);
  const [practising, setPractising] = useState(false);
  const [typed, setTyped] = useState('');
  const [verdict, setVerdict] = useState<'right' | 'wrong' | null>(null);

  useEffect(() => {
    if (!levelId) return;
    api
      .drillLesson(levelId)
      .then(setLesson)
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [levelId]);

  const start = () => router.replace(`/math/drill/play?levelId=${levelId}` as Href);

  const button = (label: string, onPress: () => void) => (
    <Pressable style={styles.button} onPress={onPress}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: lesson?.levelName ?? '学一学', headerLargeTitle: false }} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!lesson && !error ? <ActivityIndicator /> : null}

      {lesson && !practising ? (
        <>
          <Text style={styles.text}>🦉 {lesson.text}</Text>
          <Text style={styles.equation}>{lesson.example.prompt}</Text>
          <StepBreakdown steps={lesson.example.steps.slice(0, shown)} />
          {shown < lesson.example.steps.length
            ? button(shown === 0 ? '看看怎么算' : '下一步', () => setShown((n) => n + 1))
            : button('我来试一试', () => setPractising(true))}
        </>
      ) : null}

      {lesson && practising ? (
        <>
          <Text style={styles.text}>跟着练一道</Text>
          <Text style={styles.equation}>{lesson.practice.prompt.replace('□', typed || '□')}</Text>
          {verdict === 'right' ? (
            <>
              <Text style={styles.praise}>太棒了！答对啦！</Text>
              {button('开始闯关', start)}
            </>
          ) : verdict === 'wrong' ? (
            <View style={styles.wrong}>
              <Text style={styles.text}>没关系，我们一起分析一下。</Text>
              <StepBreakdown steps={lesson.practice.steps} />
              {button('再试一次', () => {
                setTyped('');
                setVerdict(null);
              })}
            </View>
          ) : (
            <NumberPad
              value={typed}
              onChange={setTyped}
              onSubmit={() => setVerdict(Number(typed) === lesson.practice.answer ? 'right' : 'wrong')}
            />
          )}
        </>
      ) : null}

      {verdict === 'right' ? null : (
        <Pressable style={styles.link} onPress={start}>
          <Text style={styles.linkText}>直接闯关</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, gap: 16, width: '100%', maxWidth: 520, alignSelf: 'center' },
  text: { fontSize: 19, lineHeight: 28, color: '#222' },
  equation: { fontSize: 48, fontWeight: '700', textAlign: 'center' },
  praise: { fontSize: 24, fontWeight: '700', color: '#16a34a', textAlign: 'center' },
  wrong: { gap: 12 },
  button: { backgroundColor: '#f59e0b', borderRadius: 14, padding: 16, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontSize: 16, color: '#2563eb' },
  error: { fontSize: 15, color: '#dc2626' },
});
