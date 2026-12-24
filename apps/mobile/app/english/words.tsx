import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack } from 'expo-router';
import { parseWordList, type EnglishWord } from '@syq/shared';
import { api } from '../../lib/api';

export default function EnglishWords() {
  const [words, setWords] = useState<EnglishWord[]>([]);
  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setWords(await api.englishWordLibrary());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    setError(null);
    try {
      await api.addEnglishWord({ word: word.trim(), meaning: meaning.trim() });
      setWord('');
      setMeaning('');
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg.startsWith('409') ? '这个单词已经有了' : msg);
    }
  };

  const [bulk, setBulk] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  const importBulk = async () => {
    setError(null);
    setSummary(null);
    // Check the format before hitting the server so the parent sees every bad line at once.
    const { words: ok, invalid } = parseWordList(bulk);
    if (invalid.length > 0) {
      setError(
        `有 ${invalid.length} 行格式不对（需要「英文 中文」），请修改或删除后再导入：\n` +
          invalid.map((l) => `• ${l}`).join('\n'),
      );
      return;
    }
    if (ok.length === 0) {
      setError('没有可导入的单词');
      return;
    }
    try {
      const r = await api.importEnglishWords(bulk);
      setSummary(
        `新增 ${r.added} 个，已存在 ${r.duplicates} 个` +
          (r.invalid.length ? `，无法识别 ${r.invalid.length} 行：${r.invalid.join(' / ')}` : ''),
      );
      // Keep only the unparsable lines so the parent can fix and re-submit them.
      setBulk(r.invalid.join('\n'));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const [confirmId, setConfirmId] = useState<string | null>(null);

  const remove = async (id: string) => {
    setError(null);
    try {
      await api.deleteEnglishWord(id);
      setConfirmId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const canAdd = word.trim() !== '' && meaning.trim() !== '';

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '单词库' }} />
      <View style={styles.form}>
        <TextInput
          style={[styles.input, styles.wordInput]}
          placeholder="英文单词"
          autoCapitalize="none"
          autoCorrect={false}
          value={word}
          onChangeText={setWord}
        />
        <TextInput
          style={[styles.input, styles.meaningInput]}
          placeholder="中文意思，如 球；舞会"
          value={meaning}
          onChangeText={setMeaning}
        />
        <Pressable
          style={[styles.add, !canAdd && styles.addDisabled]}
          disabled={!canAdd}
          onPress={() => void add()}
        >
          <Text style={styles.addText}>添加</Text>
        </Pressable>
      </View>
      <Pressable onPress={() => setBulkOpen((o) => !o)}>
        <Text style={styles.link}>{bulkOpen ? '收起批量导入' : '批量导入'}</Text>
      </Pressable>
      {bulkOpen ? (
        <View style={styles.bulk}>
          <TextInput
            style={[styles.input, styles.bulkInput]}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={'每行一个：英文 中文，例如\nred 红色；红的\nhow many 多少（询问数量）'}
            value={bulk}
            onChangeText={setBulk}
          />
          <Pressable
            style={[styles.add, bulk.trim() === '' && styles.addDisabled]}
            disabled={bulk.trim() === ''}
            onPress={() => void importBulk()}
          >
            <Text style={styles.addText}>导入</Text>
          </Pressable>
        </View>
      ) : null}
      {summary ? <Text style={styles.summary}>{summary}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <FlatList
        data={words}
        keyExtractor={(w) => w.id}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={styles.rowWord}>{item.word}</Text>
            <Text style={styles.rowMeaning}>{item.meaning}</Text>
            {confirmId === item.id ? (
              <View style={styles.confirmRow}>
                <Pressable onPress={() => void remove(item.id)}>
                  <Text style={styles.danger}>确认删除</Text>
                </Pressable>
                <Pressable onPress={() => setConfirmId(null)}>
                  <Text style={styles.link}>取消</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => setConfirmId(item.id)}>
                <Text style={styles.danger}>删除</Text>
              </Pressable>
            )}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, backgroundColor: '#fff', gap: 12 },
  form: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    minHeight: 44,
    fontSize: 16,
  },
  wordInput: { flex: 1 },
  meaningInput: { flex: 2 },
  add: {
    minHeight: 44,
    paddingHorizontal: 20,
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: '#2563eb',
  },
  addDisabled: { opacity: 0.4 },
  addText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { color: '#dc2626' },
  summary: { color: '#15803d' },
  danger: { color: '#dc2626', fontSize: 16 },
  confirmRow: { flexDirection: 'row', gap: 16 },
  link: { color: '#2563eb', fontSize: 16 },
  bulk: { gap: 8 },
  bulkInput: { minHeight: 160, paddingVertical: 10, textAlignVertical: 'top' },
  row: {
    flexDirection: 'row',
    gap: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
    alignItems: 'center',
  },
  rowWord: { fontSize: 18, fontWeight: '600', width: 140 },
  rowMeaning: { fontSize: 16, color: '#444', flex: 1 },
});
