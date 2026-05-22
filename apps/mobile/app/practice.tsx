import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import type { Exercise } from '@syq/shared';
import { api } from '../lib/api';
import { useStudentStore } from '../store/student';

export default function Practice() {
  const student = useStudentStore((s) => s.student);
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(Date.now());
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<'correct' | 'wrong' | null>(null);

  const loadNext = useCallback(async (): Promise<void> => {
    if (!student) return;
    setLoading(true);
    setPicked(null);
    setResult(null);
    try {
      const next = await api.nextExercise(student.id);
      setExercise(next);
      setStartedAt(Date.now());
    } finally {
      setLoading(false);
    }
  }, [student]);

  useEffect(() => {
    void loadNext();
  }, [loadNext]);

  const submit = async (option: string): Promise<void> => {
    if (!exercise || !student || picked) return;
    setPicked(option);
    const expected = expectedAnswer(exercise);
    const correct = option === expected;
    setResult(correct ? 'correct' : 'wrong');
    try {
      await api.submitAttempt({
        studentId: student.id,
        exerciseId: exercise.id,
        exerciseType: exercise.type,
        charId: exercise.charId,
        correct,
        givenAnswer: option,
        expectedAnswer: expected,
        durationMs: Date.now() - startedAt,
      });
    } catch {
      // Swallow — best effort, don't block UI
    }
  };

  if (!student) {
    return (
      <View style={styles.center}>
        <Text>请先在设置中创建学生信息</Text>
      </View>
    );
  }

  if (loading || !exercise) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '练习' }} />
      <Text style={styles.typeBadge}>{labelForType(exercise.type)}</Text>
      <Text style={styles.prompt}>{promptText(exercise)}</Text>

      <View style={styles.options}>
        {(exercise.options ?? []).map((opt) => {
          const expected = expectedAnswer(exercise);
          const isPicked = picked === opt;
          const isCorrect = result && opt === expected;
          return (
            <Pressable
              key={opt}
              style={[
                styles.option,
                isPicked && result === 'correct' && styles.optionCorrect,
                isPicked && result === 'wrong' && styles.optionWrong,
                isCorrect && !isPicked && styles.optionCorrect,
              ]}
              onPress={() => void submit(opt)}
              disabled={picked != null}
            >
              <Text style={styles.optionText}>{opt}</Text>
            </Pressable>
          );
        })}
      </View>

      {result && (
        <Pressable style={styles.next} onPress={() => void loadNext()}>
          <Text style={styles.nextText}>{result === 'correct' ? '答对了！下一题' : '继续努力，下一题'}</Text>
        </Pressable>
      )}
    </View>
  );
}

function expectedAnswer(ex: Exercise): string {
  switch (ex.type) {
    case 'pinyin-to-char':
    case 'fill-blank':
    case 'homophone':
      return ex.answer.char;
    case 'word-formation':
      return ex.answer.words[0] ?? '';
  }
}

function promptText(ex: Exercise): string {
  switch (ex.type) {
    case 'pinyin-to-char':
      return `请选出读音是 [${ex.prompt.pinyin}] 的字`;
    case 'word-formation':
      return `请用「${ex.prompt.char}」组词`;
    case 'fill-blank':
      return ex.prompt.sentence;
    case 'homophone':
      return ex.prompt.sentence;
  }
}

function labelForType(t: Exercise['type']): string {
  return {
    'pinyin-to-char': '看拼音选字',
    'word-formation': '组词',
    'fill-blank': '填空',
    homophone: '同音字',
  }[t];
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 20, backgroundColor: '#fff' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  typeBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#fde68a',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 14,
  },
  prompt: { fontSize: 28, fontWeight: '600', marginVertical: 16 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  option: {
    paddingHorizontal: 28,
    paddingVertical: 20,
    borderRadius: 12,
    backgroundColor: '#f3f4f6',
    minWidth: 80,
    alignItems: 'center',
  },
  optionCorrect: { backgroundColor: '#bbf7d0' },
  optionWrong: { backgroundColor: '#fecaca' },
  optionText: { fontSize: 28, fontWeight: '500' },
  next: {
    marginTop: 'auto',
    backgroundColor: '#f59e0b',
    padding: 18,
    borderRadius: 12,
    alignItems: 'center',
  },
  nextText: { color: '#fff', fontSize: 18, fontWeight: '700' },
});
