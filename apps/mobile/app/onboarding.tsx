import { useState } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { api } from '../lib/api';
import { useStudentStore } from '../store/student';

const GRADES = [1, 2, 3, 4, 5, 6];
const TERMS: Array<{ value: 'first' | 'second'; label: string }> = [
  { value: 'first', label: '上学期' },
  { value: 'second', label: '下学期' },
];

export default function Onboarding() {
  const router = useRouter();
  const setStudent = useStudentStore((s) => s.set);

  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [grade, setGrade] = useState<number>(1);
  const [term, setTerm] = useState<'first' | 'second'>('first');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (): Promise<void> => {
    const ageNum = Number(age);
    if (!name.trim()) {
      Alert.alert('请填写姓名');
      return;
    }
    if (!Number.isInteger(ageNum) || ageNum < 5 || ageNum > 20) {
      Alert.alert('请输入合理的年龄（5-20）');
      return;
    }
    setSubmitting(true);
    try {
      const created = await api.createStudent({ name: name.trim(), age: ageNum, grade, term });
      await setStudent(created);
      router.replace('/');
    } catch (err) {
      Alert.alert('创建失败', err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '欢迎', headerBackVisible: false }} />
      <Text style={styles.title}>先告诉我一点你的信息</Text>

      <View style={styles.field}>
        <Text style={styles.label}>姓名</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="孩子的名字"
          autoFocus
        />
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>年龄</Text>
        <TextInput
          style={styles.input}
          value={age}
          onChangeText={setAge}
          placeholder="6"
          keyboardType="number-pad"
        />
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>年级</Text>
        <View style={styles.row}>
          {GRADES.map((g) => (
            <Pressable
              key={g}
              style={[styles.chip, grade === g && styles.chipActive]}
              onPress={() => setGrade(g)}
            >
              <Text style={[styles.chipText, grade === g && styles.chipTextActive]}>{g}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>学期</Text>
        <View style={styles.row}>
          {TERMS.map((t) => (
            <Pressable
              key={t.value}
              style={[styles.chip, styles.chipWide, term === t.value && styles.chipActive]}
              onPress={() => setTerm(t.value)}
            >
              <Text style={[styles.chipText, term === t.value && styles.chipTextActive]}>
                {t.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <Pressable
        style={[styles.submit, submitting && styles.submitDisabled]}
        onPress={submit}
        disabled={submitting}
      >
        <Text style={styles.submitText}>{submitting ? '创建中…' : '开始学习'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 20, backgroundColor: '#fff' },
  title: { fontSize: 24, fontWeight: '700', marginBottom: 8 },
  field: { gap: 8 },
  label: { fontSize: 16, color: '#444' },
  input: {
    fontSize: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: '#f3f4f6',
    minWidth: 56,
    alignItems: 'center',
  },
  chipWide: { paddingHorizontal: 24 },
  chipActive: { backgroundColor: '#fde68a' },
  chipText: { fontSize: 16, color: '#333' },
  chipTextActive: { fontWeight: '700' },
  submit: {
    marginTop: 16,
    backgroundColor: '#f59e0b',
    padding: 18,
    borderRadius: 12,
    alignItems: 'center',
  },
  submitDisabled: { opacity: 0.5 },
  submitText: { color: '#fff', fontSize: 18, fontWeight: '700' },
});
