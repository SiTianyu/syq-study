import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { type Href, Stack, useRouter } from 'expo-router';
import type { ImportCharEntry } from '@syq/shared';
import { api, ApiError } from '../../lib/api';
import { useImportStore } from '../../store/import';

export default function LibraryPreview() {
  const router = useRouter();
  const { preview, clear } = useImportStore();
  const [entries, setEntries] = useState<ImportCharEntry[]>(preview?.entries ?? []);
  const [enabled, setEnabled] = useState<boolean[]>(
    () => preview?.entries.map(() => true) ?? [],
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!preview) {
    return (
      <View style={styles.center}>
        <Text>没有预览数据</Text>
        <Pressable onPress={() => router.replace('/library/import' as Href)}>
          <Text style={styles.link}>返回导入</Text>
        </Pressable>
      </View>
    );
  }

  const updateEntry = (idx: number, patch: Partial<ImportCharEntry>) => {
    setEntries((prev) => prev.map((e, i) => (i === idx ? { ...e, ...patch } : e)));
  };

  const toggleWord = (idx: number, wordIdx: number) => {
    setEntries((prev) =>
      prev.map((e, i) => {
        if (i !== idx) return e;
        const words = e.words.filter((_, wi) => wi !== wordIdx);
        return { ...e, words };
      }),
    );
  };

  const confirm = async () => {
    const selected = entries.filter((_, i) => enabled[i]);
    if (selected.length === 0) {
      setError('请至少保留一个字');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await api.importConfirm({
        grade: preview.grade,
        term: preview.term,
        unit: preview.unit,
        entries: selected,
      });
      clear();
      router.replace('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const { summary } = preview;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '确认入库' }} />

      <Text style={styles.summary}>
        预览：新字 {summary.newChars} · 更新 {summary.updatedChars} · 新词 {summary.newWords} ·
        跳过已有词 {summary.skippedWords}
      </Text>
      <Text style={styles.hint}>请核对拼音和词组，可取消勾选不需要的字</Text>

      {entries.map((entry, idx) => (
        <View key={`${entry.char}-${idx}`} style={[styles.card, !enabled[idx] && styles.cardOff]}>
          <Pressable
            style={styles.checkRow}
            onPress={() =>
              setEnabled((prev) => prev.map((v, i) => (i === idx ? !v : v)))
            }
          >
            <Text style={styles.check}>{enabled[idx] ? '☑' : '☐'}</Text>
            <Text style={styles.charLabel}>{entry.char}</Text>
          </Pressable>
          <Text style={styles.fieldLabel}>拼音</Text>
          <TextInput
            style={styles.input}
            value={entry.pinyin}
            onChangeText={(t) => updateEntry(idx, { pinyin: t })}
            editable={enabled[idx]}
          />
          <Text style={styles.fieldLabel}>词组（点 × 删除）</Text>
          <View style={styles.wordRow}>
            {entry.words.map((w, wi) => (
              <Pressable
                key={`${w}-${wi}`}
                style={styles.wordChip}
                onPress={() => toggleWord(idx, wi)}
                disabled={!enabled[idx]}
              >
                <Text>{w} ×</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.input}
            placeholder="追加词组，逗号分隔"
            editable={enabled[idx]}
            onSubmitEditing={(e) => {
              const extra = e.nativeEvent.text
                .split(/[,，]/)
                .map((s) => s.trim())
                .filter(Boolean);
              if (extra.length) {
                updateEntry(idx, { words: [...entry.words, ...extra] });
              }
            }}
          />
        </View>
      ))}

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
      {error && <Text style={styles.error}>{error}</Text>}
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
  summary: { fontSize: 16, fontWeight: '600' },
  hint: { fontSize: 14, color: '#6b7280', marginBottom: 8 },
  card: {
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  cardOff: { opacity: 0.45 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  check: { fontSize: 20 },
  charLabel: { fontSize: 28, fontWeight: '700' },
  fieldLabel: { fontSize: 13, color: '#6b7280' },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    padding: 10,
    fontSize: 16,
  },
  wordRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  wordChip: {
    backgroundColor: '#fef3c7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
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
