import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack } from 'expo-router';
import type { EnglishWord } from '@syq/shared';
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
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <FlatList
        data={words}
        keyExtractor={(w) => w.id}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={styles.rowWord}>{item.word}</Text>
            <Text style={styles.rowMeaning}>{item.meaning}</Text>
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
  row: {
    flexDirection: 'row',
    gap: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  rowWord: { fontSize: 18, fontWeight: '600', width: 140 },
  rowMeaning: { fontSize: 16, color: '#444', flex: 1 },
});
