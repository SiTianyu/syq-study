import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { type Href, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { HomeworkReview, HomeworkReviewItem } from '@syq/shared';
import { HomeworkImageOverlay } from '../../../components/HomeworkImageOverlay';
import { api, ApiError } from '../../../lib/api';
import { useHomeworkStore } from '../../../store/homework';

export default function HomeworkReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { imageUri, clear } = useHomeworkStore();
  const [review, setReview] = useState<HomeworkReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const data = await api.getHomeworkReview(id);
      setReview(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const patchItem = (itemId: string, patch: Partial<HomeworkReviewItem>) => {
    setReview((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((it) =>
          it.id === itemId ? { ...it, ...patch } : it,
        ),
      };
    });
  };

  const saveItems = async () => {
    if (!review || !id) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.patchHomeworkItems(
        id,
        review.items.map((it) => ({
          id: it.id,
          questionType: it.questionType,
          prompt: it.prompt,
          studentAnswer: it.studentAnswer,
          expectedAnswer: it.expectedAnswer,
          isCorrect: it.isCorrect,
        })),
      );
      setReview(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const confirm = async () => {
    if (!review || !id) return;
    setSaving(true);
    setError(null);
    try {
      await api.patchHomeworkItems(
        id,
        review.items.map((it) => ({
          id: it.id,
          questionType: it.questionType,
          prompt: it.prompt,
          studentAnswer: it.studentAnswer,
          expectedAnswer: it.expectedAnswer,
          isCorrect: it.isCorrect,
        })),
      );
      await api.confirmHomeworkReview(id);
      clear();
      router.replace('/wrong-book' as Href);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading || !review) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: '确认批改' }} />
        <ActivityIndicator />
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    );
  }

  if (review.status !== 'draft') {
    return (
      <View style={styles.center}>
        <Text>该批改已确认或已取消</Text>
        <Pressable onPress={() => router.replace('/' as Href)}>
          <Text style={styles.link}>回首页</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '确认批改' }} />
      <Text style={styles.note}>以下方列表为准；图上 ✓/✗ 仅供参考。</Text>

      {imageUri ? (
        <HomeworkImageOverlay imageUri={imageUri} items={review.items} />
      ) : null}

      {review.items.map((it) => (
        <View key={it.id} style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.label}>对错</Text>
            <Switch
              value={it.isCorrect}
              onValueChange={(v) => patchItem(it.id, { isCorrect: v })}
            />
            <Text>{it.isCorrect ? '✓ 对' : '✗ 错'}</Text>
          </View>
          <Text style={styles.label}>题干</Text>
          <TextInput
            style={styles.input}
            value={it.prompt}
            onChangeText={(t) => patchItem(it.id, { prompt: t })}
            multiline
          />
          <Text style={styles.label}>孩子答案</Text>
          <TextInput
            style={styles.input}
            value={it.studentAnswer}
            onChangeText={(t) => patchItem(it.id, { studentAnswer: t })}
          />
          <Text style={styles.label}>参考答案</Text>
          <TextInput
            style={styles.input}
            value={it.expectedAnswer}
            onChangeText={(t) => patchItem(it.id, { expectedAnswer: t })}
          />
        </View>
      ))}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable
        style={[styles.btn, styles.btnSecondary]}
        onPress={() => void saveItems()}
        disabled={saving}
      >
        <Text style={styles.btnText}>保存修改</Text>
      </Pressable>
      <Pressable style={styles.btn} onPress={() => void confirm()} disabled={saving}>
        {saving ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={[styles.btnText, styles.btnTextPrimary]}>确认并加入错题本</Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  note: { fontSize: 13, color: '#666' },
  card: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontSize: 13, color: '#666', fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    padding: 8,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  btn: {
    backgroundColor: '#fde68a',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnSecondary: { backgroundColor: '#e5e7eb' },
  btnText: { fontSize: 17, fontWeight: '600' },
  btnTextPrimary: { color: '#1f2937' },
  error: { color: '#dc2626' },
  link: { color: '#2563eb', marginTop: 12 },
});
