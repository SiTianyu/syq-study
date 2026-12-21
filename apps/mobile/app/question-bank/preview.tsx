import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { type Href, Stack, useRouter } from 'expo-router';
import type { ExtractedQuestion } from '@syq/shared';
import type { PickedImage } from '../../components/ImagePicker';
import { api, ApiError } from '../../lib/api';
import { useQuestionCaptureStore } from '../../store/question-capture';
import { useStudentStore } from '../../store/student';

function localUriFor(img: PickedImage): string {
  if (typeof img.data === 'string') return img.data;
  return Platform.OS === 'web' ? URL.createObjectURL(img.data) : '';
}

export default function QuestionPreview() {
  const router = useRouter();
  const { student } = useStudentStore();
  const { image, questions: initial, subject, clear } = useQuestionCaptureStore();
  const [questions, setQuestions] = useState<ExtractedQuestion[]>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!image || !student) {
    return (
      <View style={styles.center}>
        <Text>没有录题数据</Text>
        <Pressable onPress={() => router.replace('/question-bank/capture' as Href)}>
          <Text style={styles.link}>返回录题</Text>
        </Pressable>
      </View>
    );
  }

  const uri = localUriFor(image);

  const patch = (idx: number, p: Partial<ExtractedQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...p } : q)));
  };
  const addQuestion = () => {
    setQuestions((prev) => [...prev, { questionType: 'other', prompt: '', expectedAnswer: '' }]);
  };
  const removeQuestion = (idx: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const confirm = async () => {
    if (questions.length === 0) {
      setError('请至少保留一道题');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await api.createQuestions(image, { studentId: student.id, subject, questions });
      clear();
      router.replace('/question-bank' as Href);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '确认入库' }} />

      {uri ? <Image source={{ uri }} style={styles.preview} resizeMode="contain" /> : null}
      <Text style={styles.hint}>核对题干与参考答案，可增删题目，确认后存入题库</Text>

      {questions.map((q, idx) => (
        <View key={idx} style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardIndex}>第 {idx + 1} 题</Text>
            <Pressable onPress={() => removeQuestion(idx)}>
              <Text style={styles.remove}>删除</Text>
            </Pressable>
          </View>

          <Text style={styles.fieldLabel}>题型</Text>
          <TextInput
            style={styles.input}
            value={q.questionType}
            onChangeText={(t) => patch(idx, { questionType: t })}
            placeholder="fill-blank / word-formation / ..."
            placeholderTextColor="#9ca3af"
          />

          <Text style={styles.fieldLabel}>题干</Text>
          <TextInput
            style={[styles.input, styles.multiline]}
            value={q.prompt}
            onChangeText={(t) => patch(idx, { prompt: t })}
            multiline
            textAlignVertical="top"
            placeholder="题目内容，填空用 ___ 表示空"
            placeholderTextColor="#9ca3af"
          />

          <Text style={styles.fieldLabel}>参考答案</Text>
          <TextInput
            style={styles.input}
            value={q.expectedAnswer}
            // Editing the answer is the parent's check, so the warning has done its job.
            onChangeText={(t) => patch(idx, { expectedAnswer: t, answerUnverified: false })}
            placeholder="可留空"
            placeholderTextColor="#9ca3af"
          />
          {q.equation ? <Text style={styles.hint}>列式：{q.equation}</Text> : null}
          {q.answerUnverified ? (
            <Text style={styles.warn}>答案待核对：列式算出的结果与答案不一致，请检查后修改</Text>
          ) : null}

          {subject === 'chinese' ? (
            <>
            <Text style={styles.fieldLabel}>关联字（可选，单字）</Text>
            <TextInput
              style={styles.input}
              value={q.relatedChar ?? ''}
              onChangeText={(t) => patch(idx, { relatedChar: t })}
              maxLength={1}
              placeholder="如 春"
              placeholderTextColor="#9ca3af"
            />
            </>
          ) : null}
        </View>
      ))}

      <Pressable style={styles.addBtn} onPress={addQuestion}>
        <Text style={styles.addText}>+ 添加一题</Text>
      </Pressable>

      <Pressable
        style={[styles.button, loading && styles.buttonDisabled]}
        onPress={() => void confirm()}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>确认入库</Text>
        )}
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={styles.cancelBtn} onPress={() => router.back()}>
        <Text>返回修改</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 16, gap: 12, maxWidth: 720, alignSelf: 'center', width: '100%' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  link: { color: '#2563eb' },
  preview: { width: '100%', height: 240, borderRadius: 12, backgroundColor: '#f3f4f6' },
  hint: { fontSize: 14, color: '#6b7280' },
  warn: { fontSize: 14, color: '#b45309' },
  card: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, gap: 6 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardIndex: { fontSize: 15, fontWeight: '700' },
  remove: { color: '#dc2626', fontSize: 14 },
  fieldLabel: { fontSize: 13, color: '#6b7280' },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 10, fontSize: 16 },
  multiline: { minHeight: 64 },
  addBtn: { alignItems: 'center', padding: 12, borderRadius: 8, backgroundColor: '#f3f4f6' },
  addText: { color: '#2563eb', fontSize: 15, fontWeight: '600' },
  button: {
    backgroundColor: '#16a34a',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { color: '#b91c1c' },
  cancelBtn: { alignItems: 'center', padding: 12 },
});
