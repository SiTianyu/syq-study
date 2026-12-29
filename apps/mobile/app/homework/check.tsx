import { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
} from 'react-native';
import { type Href, Stack, useRouter } from 'expo-router';
import type { Subject } from '@syq/shared';
import { ImagePicker, type PickedImage } from '../../components/ImagePicker';
import { SubjectToggle, SUBJECT_LABEL } from '../../components/SubjectToggle';
import { api, ApiError } from '../../lib/api';
import { useHomeworkStore } from '../../store/homework';
import { useStudentStore } from '../../store/student';

export default function HomeworkCheck() {
  const router = useRouter();
  const { student } = useStudentStore();
  const { setImageUri } = useHomeworkStore();
  const [subject, setSubject] = useState<Subject>('chinese');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!student) return null;

  const onImagePicked = async (img: PickedImage) => {
    setLoading(true);
    setError(null);
    const localUri =
      typeof img.data === 'string'
        ? img.data
        : Platform.OS === 'web'
          ? URL.createObjectURL(img.data)
          : '';
    try {
      const review = await api.gradeHomework(img, { studentId: student.id, subject });
      setImageUri(localUri || null);
      router.push(`/homework/review/${review.id}` as Href);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '检查作业' }} />
      <SubjectToggle value={subject} onChange={setSubject} disabled={loading} />
      <Text style={styles.hint}>
        拍摄或选择已完成的{SUBJECT_LABEL[subject]}作业。AI 会逐题判对错，家长确认后才进入错题本。
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? (
        <ActivityIndicator size="large" style={styles.spinner} />
      ) : (
        <ImagePicker
          onPick={onImagePicked}
          onError={setError}
          disabled={loading}
        />
      )}
      <Pressable onPress={() => router.back()} style={styles.back}>
        <Text>返回</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 24, gap: 16, width: '100%', maxWidth: 720, alignSelf: 'center' },
  hint: { fontSize: 16, color: '#444', lineHeight: 24 },
  error: { color: '#dc2626', fontSize: 14 },
  spinner: { marginVertical: 24 },
  back: { marginTop: 8, padding: 12 },
});
