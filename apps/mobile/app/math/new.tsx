import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type Href, Stack, useRouter } from 'expo-router';
import {
  MATH_LEVEL_LABEL,
  MATH_QUESTIONS_PER_LEVEL,
  MATH_WORKSHEET_ITEM_COUNT,
  type MasteryLevel,
  type MathGrade,
  type MathTopic,
  type ProfileNode,
} from '@syq/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/error-message';
import { LEVEL_COLOR } from '../../lib/mastery-level';
import { useStudentStore } from '../../store/student';

const GRADES: Array<{ value: MathGrade; label: string }> = [
  { value: 2, label: '二年级' },
  { value: 3, label: '三年级' },
];

const LEVEL_NAMES = Object.values(MATH_LEVEL_LABEL).join('、');

function collectLevels(nodes: ProfileNode[], into: Record<string, MasteryLevel>): void {
  for (const node of nodes) {
    into[node.id] = node.level;
    collectLevels(node.children, into);
  }
}

function Segments<T extends number>({
  options,
  value,
  disabled,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.segments}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          disabled={disabled}
          style={[styles.segment, o.value === value && styles.segmentActive]}
          onPress={() => onChange(o.value)}
        >
          <Text style={[styles.segmentText, o.value === value && styles.segmentTextActive]}>
            {o.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function NewWorksheet() {
  const router = useRouter();
  const student = useStudentStore((s) => s.student);
  const [pickedGrade, setPickedGrade] = useState<MathGrade | null>(null);
  const [topics, setTopics] = useState<MathTopic[]>([]);
  const [levels, setLevels] = useState<Record<string, MasteryLevel>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const grade: MathGrade = pickedGrade ?? (student && student.grade >= 3 ? 3 : 2);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setTopics([]);
    setSelected([]);
    api
      .mathTopics(grade)
      .then((data) => {
        if (active) setTopics(data);
      })
      .catch((e: unknown) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [grade]);

  useEffect(() => {
    if (!student) return;
    api
      .studentProfile(student.id, 'math')
      .then((profile) => {
        const map: Record<string, MasteryLevel> = {};
        collectLevels(profile.roots, map);
        setLevels(map);
      })
      // The dots are only a hint; picking topics must work without them.
      .catch(() => setLevels({}));
  }, [student]);

  if (!student) return null;

  const full = selected.length >= MATH_WORKSHEET_ITEM_COUNT;

  const toggle = (id: string) =>
    setSelected((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const generate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const { worksheet, requestedCount, templateFallback } = await api.createMathWorksheet({
        studentId: student.id,
        grade,
        topicIds: selected,
      });
      if (!mounted.current) return;
      const missing = requestedCount - worksheet.itemCount;
      router.replace({
        pathname: '/math/worksheet/[id]',
        params: {
          id: worksheet.id,
          ...(missing > 0 ? { missing } : {}),
          ...(templateFallback
            ? { fallback: templateFallback.count, reason: templateFallback.reason }
            : {}),
        },
      } as Href);
    } catch (e) {
      setError(errorMessage(e));
      setGenerating(false);
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '出一份新卷' }} />
      <ScrollView contentContainerStyle={styles.content}>
        <Segments options={GRADES} value={grade} disabled={generating} onChange={setPickedGrade} />
        <Text style={styles.summary}>
          每份 {MATH_WORKSHEET_ITEM_COUNT} 题：{LEVEL_NAMES}各 {MATH_QUESTIONS_PER_LEVEL} 题。已选{' '}
          {selected.length}/{MATH_WORKSHEET_ITEM_COUNT} 个题型。
        </Text>
        <Text style={styles.hint}>圆点颜色表示掌握情况：红=需加强 黄=一般 绿=掌握 灰=未评估</Text>

        {loading ? <ActivityIndicator /> : null}

        {topics.map((topic) => {
          const checked = selected.includes(topic.id);
          const disabled = generating || (full && !checked);
          return (
            <Pressable
              key={topic.id}
              style={[styles.row, checked && styles.rowChecked, disabled && styles.off]}
              disabled={disabled}
              onPress={() => toggle(topic.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked, disabled }}
            >
              <View
                style={[styles.dot, { backgroundColor: LEVEL_COLOR[levels[topic.id] ?? 'unassessed'] }]}
              />
              <View style={styles.rowBody}>
                <Text style={styles.name}>{topic.name}</Text>
                <Text style={styles.hint}>{topic.description}</Text>
              </View>
              <Text style={[styles.check, !checked && styles.checkHidden]}>✓</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable
        style={[styles.generate, (selected.length === 0 || generating) && styles.off]}
        disabled={selected.length === 0 || generating}
        onPress={() => void generate()}
      >
        {generating ? <ActivityIndicator color="#fff" /> : null}
        <Text style={styles.generateText}>
          {generating
            ? 'AI 正在出题，可能需要一两分钟…'
            : `生成练习卷（${MATH_WORKSHEET_ITEM_COUNT} 题）`}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, backgroundColor: '#fff', gap: 12 },
  content: { gap: 12, paddingBottom: 12 },
  segments: { flexDirection: 'row', gap: 8 },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: { backgroundColor: '#fde68a' },
  segmentText: { fontSize: 16, color: '#555' },
  segmentTextActive: { color: '#111', fontWeight: '600' },
  hint: { fontSize: 12, color: '#666' },
  summary: { fontSize: 14, color: '#444' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    padding: 10,
  },
  rowChecked: { borderColor: '#f59e0b', backgroundColor: '#fffbeb' },
  dot: { width: 14, height: 14, borderRadius: 7 },
  rowBody: { flex: 1, gap: 2 },
  name: { fontSize: 17, fontWeight: '600' },
  check: { width: 24, textAlign: 'center', fontSize: 20, fontWeight: '700', color: '#f59e0b' },
  checkHidden: { opacity: 0 },
  off: { opacity: 0.4 },
  error: { fontSize: 14, color: '#dc2626' },
  generate: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#f59e0b',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  generateText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
