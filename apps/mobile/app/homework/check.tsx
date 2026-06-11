import { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { type Href, Stack, useRouter } from 'expo-router';
import { ImagePicker, type PickedImage } from '../../components/ImagePicker';
import { api, ApiError } from '../../lib/api';
import { useHomeworkStore } from '../../store/homework';
import { useStudentStore } from '../../store/student';

export default function HomeworkCheck() {
  const router = useRouter();
  const { student } = useStudentStore();
  const { setImageUri } = useHomeworkStore();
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
      const review = await api.gradeHomework(img, { studentId: student.id });
      setImageUri(localUri || null);
      router.push(`/homework/review/${review.id}` as Href);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '检查作业' }} />
      <Text style={styles.hint}>
        拍摄或选择已完成的语文作业。AI 会逐题判对错，家长确认后才进入错题本。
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 16, backgroundColor: '#fff' },
  hint: { fontSize: 16, color: '#444', lineHeight: 24 },
  error: { color: '#dc2626', fontSize: 14 },
  spinner: { marginVertical: 24 },
  back: { marginTop: 8, padding: 12 },
});
