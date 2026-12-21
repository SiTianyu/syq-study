import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { type Href, Stack, useRouter } from 'expo-router';
import type { ExtractedQuestion, Subject } from '@syq/shared';
import { ImagePicker, type PickedImage } from '../../components/ImagePicker';
import { SubjectToggle, SUBJECT_LABEL } from '../../components/SubjectToggle';
import { api, ApiError } from '../../lib/api';
import { useQuestionCaptureStore } from '../../store/question-capture';
import { useStudentStore } from '../../store/student';

function localUriFor(img: PickedImage): string {
  if (typeof img.data === 'string') return img.data;
  return Platform.OS === 'web' ? URL.createObjectURL(img.data) : '';
}

export default function QuestionCapture() {
  const router = useRouter();
  const { student } = useStudentStore();
  const { setCapture } = useQuestionCaptureStore();
  const [picked, setPicked] = useState<PickedImage | null>(null);
  const [uri, setUri] = useState<string>('');
  const [subject, setSubject] = useState<Subject>('chinese');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!student) return null;

  const onPick = (img: PickedImage) => {
    setError(null);
    setPicked(img);
    setUri(localUriFor(img));
  };

  const goPreview = (questions: ExtractedQuestion[]) => {
    if (!picked) return;
    setCapture(picked, questions, subject);
    router.push('/question-bank/preview' as Href);
  };

  const runExtract = async () => {
    if (!picked) return;
    setLoading(true);
    setError(null);
    try {
      const { questions } = await api.extractQuestions(picked, { studentId: student.id, subject });
      goPreview(questions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const goManual = () => {
    goPreview([{ questionType: 'other', prompt: '', expectedAnswer: '' }]);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '录题' }} />
      <SubjectToggle value={subject} onChange={setSubject} disabled={loading} />
      <Text style={styles.hint}>
        拍摄或上传一道{SUBJECT_LABEL[subject]}印刷题目。AI 会提取题干和参考答案，下一步可编辑确认后入库。
      </Text>

      {!picked ? (
        <ImagePicker onPick={onPick} onError={setError} disabled={loading} />
      ) : (
        <View style={styles.previewWrap}>
          {uri ? <Image source={{ uri }} style={styles.preview} resizeMode="contain" /> : null}
          {loading ? (
            <ActivityIndicator size="large" style={styles.spinner} />
          ) : (
            <>
              <Pressable style={styles.button} onPress={() => void runExtract()}>
                <Text style={styles.buttonText}>AI 识别题目</Text>
              </Pressable>
              <Pressable style={[styles.button, styles.buttonAlt]} onPress={goManual}>
                <Text style={styles.buttonText}>手动录入（跳过识别）</Text>
              </Pressable>
              <Pressable
                style={styles.linkBtn}
                onPress={() => {
                  setPicked(null);
                  setUri('');
                }}
              >
                <Text style={styles.linkText}>重新选择图片</Text>
              </Pressable>
            </>
          )}
        </View>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, gap: 14, maxWidth: 720, alignSelf: 'center', width: '100%' },
  hint: { fontSize: 15, color: '#444', lineHeight: 22 },
  previewWrap: { gap: 12 },
  preview: {
    width: '100%',
    height: 280,
    borderRadius: 12,
    backgroundColor: '#f3f4f6',
  },
  spinner: { marginVertical: 24 },
  button: {
    backgroundColor: '#f59e0b',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  buttonAlt: { backgroundColor: '#6b7280' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  linkBtn: { alignItems: 'center', padding: 8 },
  linkText: { color: '#2563eb', fontSize: 15 },
  error: { color: '#b91c1c', fontSize: 14 },
});
