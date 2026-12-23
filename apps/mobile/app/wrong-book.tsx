import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { type Href, Stack, useRouter } from 'expo-router';
import type { WrongRecord, WrongRecordSubject } from '@syq/shared';
import { SubjectToggle } from '../components/SubjectToggle';
import { api } from '../lib/api';
import { useDiagnosisStore } from '../store/diagnosis';
import { useStudentStore } from '../store/student';

const SUBJECTS: WrongRecordSubject[] = ['chinese', 'math', 'english'];

const SOURCE_LABEL: Record<string, string> = {
  practice: '练习',
  homework: '作业',
};

export default function WrongBook() {
  const router = useRouter();
  const startDiagnosis = useDiagnosisStore((s) => s.start);
  const student = useStudentStore((s) => s.student);
  const [items, setItems] = useState<WrongRecord[]>([]);
  const [subject, setSubject] = useState<WrongRecordSubject>('chinese');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      if (!student) return;
      setLoading(true);
      try {
        const data = await api.wrongRecords(student.id, { source: 'practice,homework', subject });
        setItems(data);
      } finally {
        setLoading(false);
      }
    })();
  }, [student, subject]);

  if (!student) return null;

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '错题本' }} />
      <SubjectToggle value={subject} onChange={setSubject} subjects={SUBJECTS} />
      {loading ? (
        <ActivityIndicator />
      ) : items.length === 0 ? (
        <Text style={styles.empty}>暂时没有错题，太棒了！</Text>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(it) => it.id}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={styles.tags}>
                <Text style={styles.tag}>{SOURCE_LABEL[item.source] ?? item.source}</Text>
              </View>
              <Text style={styles.title}>{item.title}</Text>
              {item.prompt ? (
                <Text style={styles.prompt} numberOfLines={2}>
                  {item.prompt}
                </Text>
              ) : null}
              <Text style={styles.answer}>
                你的答案：{item.givenAnswer || '—'} · 参考：{item.expectedAnswer || '—'}
              </Text>
              <Text style={styles.miss}>错 {item.missCount} 次</Text>
              {item.subject !== 'english' ? (
                <Pressable
                  style={styles.diagnose}
                  onPress={() =>
                    void startDiagnosis(item.id).then((sid) => router.push(`/diagnosis/${sid}` as Href))
                  }
                >
                  <Text style={styles.diagnoseText}>诊断</Text>
                </Pressable>
              ) : null}
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, backgroundColor: '#fff', gap: 12 },
  empty: { fontSize: 18, color: '#666', textAlign: 'center', marginTop: 40 },
  row: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
    gap: 4,
  },
  tags: { flexDirection: 'row', gap: 6 },
  tag: {
    fontSize: 12,
    color: '#1d4ed8',
    backgroundColor: '#dbeafe',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
  title: { fontSize: 17, fontWeight: '600' },
  prompt: { fontSize: 14, color: '#444' },
  answer: { fontSize: 13, color: '#555' },
  miss: { fontSize: 12, color: '#dc2626' },
  diagnose: {
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: 20,
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: '#2563eb',
    marginTop: 4,
  },
  diagnoseText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
