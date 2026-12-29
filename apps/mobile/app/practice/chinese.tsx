import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import type { Exercise, ExerciseType } from '@syq/shared';
import { api } from '../../lib/api';
import { useStudentStore } from '../../store/student';

const VALID_TYPES: readonly ExerciseType[] = [
  'pinyin-to-char',
  'word-formation',
  'fill-blank',
  'homophone',
];

export default function Practice() {
  const student = useStudentStore((s) => s.student);
  const params = useLocalSearchParams<{ type?: string }>();
  const forcedType = VALID_TYPES.find((t) => t === params.type);
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [startedAt, setStartedAt] = useState(Date.now());
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<'correct' | 'wrong' | null>(null);

  const loadNext = useCallback(async (): Promise<void> => {
    if (!student) return;
    setLoading(true);
    setPicked(new Set());
    setResult(null);
    try {
      const next = await api.nextExercise(student.id, forcedType);
      setExercise(next);
      setStartedAt(Date.now());
    } finally {
      setLoading(false);
    }
  }, [student, forcedType]);

  useEffect(() => {
    void loadNext();
  }, [loadNext]);

  const isMulti = exercise?.type === 'word-formation';
  const correctAnswers = exercise ? answersFor(exercise) : [];

  const togglePick = (option: string): void => {
    if (result) return;
    if (isMulti) {
      setPicked((prev) => {
        const next = new Set(prev);
        if (next.has(option)) next.delete(option);
        else next.add(option);
        return next;
      });
    } else {
      void submitSingle(option);
    }
  };

  const submitSingle = async (option: string): Promise<void> => {
    if (!exercise || !student) return;
    const expected = correctAnswers[0] ?? '';
    const correct = option === expected;
    setPicked(new Set([option]));
    setResult(correct ? 'correct' : 'wrong');
    void recordAttempt(correct, option, expected);
  };

  const submitMulti = async (): Promise<void> => {
    if (!exercise || !student || picked.size === 0) return;
    const expectedSet = new Set(correctAnswers);
    const correct =
      picked.size === expectedSet.size &&
      [...picked].every((p) => expectedSet.has(p));
    setResult(correct ? 'correct' : 'wrong');
    void recordAttempt(correct, [...picked].join(','), correctAnswers.join(','));
  };

  const recordAttempt = async (
    correct: boolean,
    given: string,
    expected: string,
  ): Promise<void> => {
    if (!exercise || !student) return;
    try {
      await api.submitAttempt({
        studentId: student.id,
        exerciseId: exercise.id,
        exerciseType: exercise.type,
        charId: exercise.charId,
        correct,
        givenAnswer: given,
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

  const expectedSet = new Set(correctAnswers);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '练习' }} />
      <Text style={styles.typeBadge}>{labelForType(exercise.type)}</Text>
      <Text style={styles.prompt}>{promptText(exercise)}</Text>
      {isMulti && !result && (
        <Text style={styles.hint}>多选题：选出所有含「{exercise.type === 'word-formation' ? exercise.prompt.char : ''}」的词</Text>
      )}

      <View style={styles.options}>
        {(exercise.options ?? []).map((opt) => {
          const isPicked = picked.has(opt);
          const isExpected = expectedSet.has(opt);
          let optionStyle = styles.option;
          if (result) {
            if (isPicked && isExpected) optionStyle = styles.optionCorrect;
            else if (isPicked && !isExpected) optionStyle = styles.optionWrong;
            else if (!isPicked && isExpected) optionStyle = styles.optionMissed;
          } else if (isPicked) {
            optionStyle = styles.optionPicked;
          }
          return (
            <Pressable
              key={opt}
              style={optionStyle}
              onPress={() => togglePick(opt)}
              disabled={result != null}
            >
              <Text style={styles.optionText}>{opt}</Text>
            </Pressable>
          );
        })}
      </View>

      {isMulti && !result && (
        <Pressable
          style={picked.size === 0 ? styles.submitDisabled : styles.submit}
          onPress={() => void submitMulti()}
          disabled={picked.size === 0}
        >
          <Text style={styles.nextText}>完成</Text>
        </Pressable>
      )}

      {result && (
        <Pressable style={styles.next} onPress={() => void loadNext()}>
          <Text style={styles.nextText}>{result === 'correct' ? '答对了！下一题' : '继续努力，下一题'}</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

function answersFor(ex: Exercise): string[] {
  switch (ex.type) {
    case 'pinyin-to-char':
    case 'fill-blank':
    case 'homophone':
      return [ex.answer.char];
    case 'word-formation':
      return ex.answer.words;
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
  screen: { flex: 1, backgroundColor: '#fff' },
  content: {
    flexGrow: 1,
    padding: 24,
    gap: 20,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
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
  hint: { fontSize: 14, color: '#666', marginTop: -8 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  option: {
    paddingHorizontal: 28,
    paddingVertical: 20,
    borderRadius: 12,
    backgroundColor: '#f3f4f6',
    minWidth: 80,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  optionPicked: {
    paddingHorizontal: 28,
    paddingVertical: 20,
    borderRadius: 12,
    backgroundColor: '#fef3c7',
    minWidth: 80,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#f59e0b',
  },
  optionCorrect: {
    paddingHorizontal: 28,
    paddingVertical: 20,
    borderRadius: 12,
    backgroundColor: '#bbf7d0',
    minWidth: 80,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  optionWrong: {
    paddingHorizontal: 28,
    paddingVertical: 20,
    borderRadius: 12,
    backgroundColor: '#fecaca',
    minWidth: 80,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  optionMissed: {
    paddingHorizontal: 28,
    paddingVertical: 20,
    borderRadius: 12,
    backgroundColor: '#f3f4f6',
    minWidth: 80,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#16a34a',
    borderStyle: 'dashed',
  },
  optionText: { fontSize: 28, fontWeight: '500' },
  submit: {
    backgroundColor: '#f59e0b',
    padding: 18,
    borderRadius: 12,
    alignItems: 'center',
  },
  submitDisabled: {
    backgroundColor: '#d1d5db',
    padding: 18,
    borderRadius: 12,
    alignItems: 'center',
  },
  next: {
    marginTop: 'auto',
    backgroundColor: '#f59e0b',
    padding: 18,
    borderRadius: 12,
    alignItems: 'center',
  },
  nextText: { color: '#fff', fontSize: 18, fontWeight: '700' },
});
