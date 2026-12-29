import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { api, ApiError } from '../../lib/api';
import { useStudentStore } from '../../store/student';

export default function LibraryAdd() {
  const router = useRouter();
  const { student } = useStudentStore();
  const [char, setChar] = useState('');
  const [pinyin, setPinyin] = useState('');
  const [words, setWords] = useState('');
  const [unit, setUnit] = useState('1');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  if (!student) return null;

  const submit = async () => {
    if (char.length !== 1) {
      setError('请填写单个汉字');
      return;
    }
    if (!pinyin.trim()) {
      setError('请填写拼音');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await api.importConfirm({
        grade: student.grade,
        term: student.term,
        unit: Number(unit) || 1,
        entries: [
          {
            char,
            pinyin: pinyin.trim(),
            words: words
              .split(/[,，、\s]+/)
              .map((w) => w.trim())
              .filter(Boolean),
            unit: Number(unit) || 1,
          },
        ],
      });
      setOk(true);
      setChar('');
      setPinyin('');
      setWords('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: '手动添加' }} />
      <Text style={styles.hint}>LLM 识别不准时，可在这里手工录入单个生字</Text>

      <Text style={styles.label}>汉字</Text>
      <TextInput style={styles.input} value={char} onChangeText={setChar} maxLength={1} />

      <Text style={styles.label}>拼音</Text>
      <TextInput style={styles.input} value={pinyin} onChangeText={setPinyin} autoCapitalize="none" />

      <Text style={styles.label}>词组（逗号分隔）</Text>
      <TextInput style={styles.input} value={words} onChangeText={setWords} />

      <Text style={styles.label}>单元</Text>
      <TextInput style={styles.input} value={unit} onChangeText={setUnit} keyboardType="number-pad" />

      <Pressable
        style={[styles.button, loading && styles.buttonDisabled]}
        onPress={() => void submit()}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>保存</Text>
        )}
      </Pressable>

      {ok && <Text style={styles.ok}>已入库，可去练习抽到新字</Text>}
      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable style={styles.link} onPress={() => router.back()}>
        <Text style={styles.linkText}>← 返回导入</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 24, gap: 10, maxWidth: 720, alignSelf: 'center', width: '100%' },
  hint: { fontSize: 14, color: '#6b7280', marginBottom: 8 },
  label: { fontSize: 15, color: '#444', marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    padding: 12,
    fontSize: 18,
  },
  button: {
    backgroundColor: '#f59e0b',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 16,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  ok: { color: '#047857', marginTop: 8 },
  error: { color: '#b91c1c', marginTop: 8 },
  link: { marginTop: 24 },
  linkText: { color: '#2563eb', fontSize: 15 },
});
