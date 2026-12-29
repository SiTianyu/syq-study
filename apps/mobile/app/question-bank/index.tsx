import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { type Href, Stack, useFocusEffect, useRouter } from 'expo-router';
import { MATH_LEVEL_LABEL, type MathWorksheetItem, type Subject, type WrongRecord } from '@syq/shared';
import { SubjectToggle } from '../../components/SubjectToggle';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/error-message';
import { getApiUrl } from '../../lib/storage';
import { useDiagnosisStore } from '../../store/diagnosis';
import { useStudentStore } from '../../store/student';

type Section = 'captured' | 'thinking';

const SECTIONS: Array<{ value: Section; label: string }> = [
  { value: 'captured', label: '录题' },
  { value: 'thinking', label: '思维题' },
];

function ThinkingBank({ studentId }: { studentId: string }) {
  const [items, setItems] = useState<MathWorksheetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        setError(null);
        try {
          const data = await api.mathBankItems(studentId);
          if (active) setItems(data);
        } catch (e) {
          if (active) setError(errorMessage(e));
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => {
        active = false;
      };
    }, [studentId]),
  );

  if (loading) return <ActivityIndicator style={styles.spinner} />;
  if (error) return <Text style={styles.error}>{error}</Text>;
  if (items.length === 0) {
    return <Text style={styles.empty}>还没有思维题，去「数学思维题」出一份新卷吧</Text>;
  }

  return (
    <FlatList
      data={items}
      keyExtractor={(it) => it.id}
      contentContainerStyle={styles.list}
      renderItem={({ item }) => (
        <View style={styles.row}>
          <View style={styles.rowBody}>
            <Text style={styles.title}>
              {item.topicName} · {MATH_LEVEL_LABEL[item.difficulty]}
            </Text>
            <Text style={styles.prompt}>{item.prompt}</Text>
            <Text style={styles.answer}>答案：{item.expectedAnswer}</Text>
          </View>
        </View>
      )}
    />
  );
}

export default function QuestionBank() {
  const router = useRouter();
  const startDiagnosis = useDiagnosisStore((s) => s.start);
  const student = useStudentStore((s) => s.student);
  const [items, setItems] = useState<WrongRecord[]>([]);
  const [base, setBase] = useState<string | null>(null);
  const [subject, setSubject] = useState<Subject>('chinese');
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<Section>('captured');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        if (!student) return;
        setLoading(true);
        try {
          const [data, apiBase] = await Promise.all([
            api.questionBank(student.id, subject),
            getApiUrl(),
          ]);
          if (!active) return;
          setItems(data);
          setBase(apiBase);
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => {
        active = false;
      };
    }, [student, subject]),
  );

  if (!student) return null;

  const showThinking = subject === 'math' && section === 'thinking';

  const thumbUri = (imageId: string | null): string | undefined =>
    imageId && base ? `${base.replace(/\/$/, '')}/api/images/${imageId}` : undefined;

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '题库' }} />

      <SubjectToggle value={subject} onChange={setSubject} />

      {subject === 'math' ? (
        <View style={styles.sections}>
          {SECTIONS.map((o) => (
            <Pressable
              key={o.value}
              style={[styles.section, section === o.value && styles.sectionActive]}
              onPress={() => setSection(o.value)}
              accessibilityState={{ selected: section === o.value }}
            >
              <Text style={[styles.sectionText, section === o.value && styles.sectionTextActive]}>
                {o.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {showThinking ? (
        <ThinkingBank studentId={student.id} />
      ) : (
        <>
          <Pressable
            style={styles.captureBtn}
            onPress={() => router.push('/question-bank/capture' as Href)}
          >
            <Text style={styles.captureText}>+ 录题</Text>
          </Pressable>

          {loading ? (
            <ActivityIndicator style={styles.spinner} />
          ) : items.length === 0 ? (
            <Text style={styles.empty}>题库还是空的，点「录题」拍一道题吧</Text>
          ) : (
            <FlatList
              data={items}
              keyExtractor={(it) => it.id}
              contentContainerStyle={styles.list}
              renderItem={({ item }) => {
                const uri = thumbUri(item.imageId);
                return (
                  <View style={styles.row}>
                    {uri ? <Image source={{ uri }} style={styles.thumb} resizeMode="cover" /> : null}
                    <View style={styles.rowBody}>
                      <Text style={styles.title}>{item.title}</Text>
                      {item.prompt ? (
                        <Text style={styles.prompt} numberOfLines={2}>
                          {item.prompt}
                        </Text>
                      ) : null}
                      {item.expectedAnswer ? (
                        <Text style={styles.answer}>参考：{item.expectedAnswer}</Text>
                      ) : null}
                      <Pressable
                        style={styles.diagnose}
                        onPress={() =>
                          void startDiagnosis(item.id).then((sid) =>
                            router.push(`/diagnosis/${sid}` as Href),
                          )
                        }
                      >
                        <Text style={styles.diagnoseText}>诊断</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              }}
            />
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, backgroundColor: '#fff', gap: 12 },
  sections: { flexDirection: 'row', gap: 8 },
  section: {
    flex: 1,
    minHeight: 44,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionActive: { backgroundColor: '#fde68a' },
  sectionText: { fontSize: 16, color: '#555' },
  sectionTextActive: { color: '#111', fontWeight: '600' },
  error: { fontSize: 14, color: '#dc2626' },
  captureBtn: {
    backgroundColor: '#f59e0b',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  captureText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  spinner: { marginTop: 24 },
  empty: { fontSize: 16, color: '#666', textAlign: 'center', marginTop: 40 },
  list: { gap: 12, paddingBottom: 24 },
  row: {
    flexDirection: 'row',
    gap: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    padding: 10,
  },
  thumb: { width: 72, height: 72, borderRadius: 8, backgroundColor: '#f3f4f6' },
  rowBody: { flex: 1, gap: 4 },
  title: { fontSize: 16, fontWeight: '600' },
  prompt: { fontSize: 14, color: '#444' },
  answer: { fontSize: 13, color: '#555' },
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
