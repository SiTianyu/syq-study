import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link, Redirect, Stack, useRouter } from 'expo-router';
import type { Student } from '@syq/shared';
import { api } from '../lib/api';
import { gradeLabel } from '../lib/grade-label';
import { useStudentStore } from '../store/student';

const GRADES = [1, 2, 3, 4, 5, 6];
const TERMS: Array<{ value: 'first' | 'second'; label: string }> = [
  { value: 'first', label: '上学期' },
  { value: 'second', label: '下学期' },
];

export default function Onboarding() {
  const router = useRouter();
  const setStudent = useStudentStore((s) => s.set);
  const current = useStudentStore((s) => s.student);
  const [existing, setExisting] = useState<Student[]>([]);

  useEffect(() => {
    // List failure falls back to the plain create form.
    api.listStudents().then(setExisting, () => undefined);
  }, []);

  const pick = async (s: Student): Promise<void> => {
    await setStudent(s);
    router.replace('/');
  };

  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [grade, setGrade] = useState<number>(1);
  const [term, setTerm] = useState<'first' | 'second'>('first');
  const [submitting, setSubmitting] = useState(false);
  // Inline, not Alert: react-native-web's Alert.alert is a no-op, so on web an
  // alert-only failure looks like a dead button.
  const [error, setError] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    const ageNum = Number(age);
    if (!name.trim()) {
      setError('请填写姓名');
      return;
    }
    if (!Number.isInteger(ageNum) || ageNum < 5 || ageNum > 20) {
      setError('请输入合理的年龄（5-20）');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const created = await api.createStudent({ name: name.trim(), age: ageNum, grade, term });
      await setStudent(created);
      router.replace('/');
    } catch (err) {
      setError(`创建失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (current) return <Redirect href="/" />;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: '欢迎', headerBackVisible: false }} />
      {existing.length > 0 ? (
        <View style={styles.field}>
          <Text style={styles.title}>选择已有的孩子</Text>
          {existing.map((s) => (
            <Pressable key={s.id} style={styles.studentCard} onPress={() => void pick(s)}>
              <Text style={styles.studentName}>{s.name}</Text>
              <Text style={styles.studentSub}>
                {gradeLabel(s.grade, s.term)} · {s.age} 岁
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={styles.title}>{existing.length > 0 ? '新建' : '先告诉我一点你的信息'}</Text>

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
        onPress={() => void submit()}
        disabled={submitting}
      >
        <Text style={styles.submitText}>{submitting ? '创建中…' : '开始学习'}</Text>
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {/* Escape hatch: on web the API URL falls back to the page origin (the Expo
          dev server), so a first-run user can otherwise get stuck here. */}
      <Link href="/settings" asChild>
        <Pressable style={styles.settingsLink}>
          <Text style={styles.settingsLinkText}>连不上后端？去「设置」改地址</Text>
        </Pressable>
      </Link>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24, gap: 20, backgroundColor: '#fff' },
  title: { fontSize: 24, fontWeight: '700', marginBottom: 8 },
  field: { gap: 8 },
  studentCard: { padding: 18, borderRadius: 12, backgroundColor: '#fde68a' },
  studentName: { fontSize: 20, fontWeight: '700' },
  studentSub: { fontSize: 14, color: '#555', marginTop: 2 },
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
  error: { color: '#b91c1c', fontSize: 14 },
  settingsLink: { alignItems: 'center', paddingVertical: 8 },
  settingsLinkText: { color: '#2563eb', fontSize: 15 },
});
