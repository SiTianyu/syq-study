import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import type { MasteryLevel, ProfileNode, StudentProfile, Subject } from '@syq/shared';
import { SubjectToggle } from '../components/SubjectToggle';
import { api } from '../lib/api';
import { useStudentStore } from '../store/student';

const LEVEL_COLOR: Record<MasteryLevel, string> = {
  green: '#16a34a',
  amber: '#f59e0b',
  red: '#dc2626',
  unassessed: '#d1d5db',
};

const LEVEL_LABEL: Record<MasteryLevel, string> = {
  green: '掌握',
  amber: '一般',
  red: '需加强',
  unassessed: '未评估',
};

function confidenceHint(node: ProfileNode): string {
  if (node.level === 'unassessed') return '还没有做过相关题目';
  if (node.confidence < 0.5) return `样本较少（${node.evidenceCount} 题），仅供参考`;
  if (node.confidence < 1) return `已评估 ${node.evidenceCount} 题，结果逐渐可靠`;
  return `已评估 ${node.evidenceCount} 题，结果可靠`;
}

function NodeRow({ node, depth }: { node: ProfileNode; depth: number }) {
  const [open, setOpen] = useState(depth === 0);
  const color = LEVEL_COLOR[node.level];
  const pct = node.masteryScore ?? 0;

  return (
    <View>
      <Pressable style={[styles.row, { paddingLeft: 12 + depth * 20 }]} onPress={() => setOpen((v) => !v)}>
        <View style={styles.rowHead}>
          <Text style={styles.name}>
            {node.children.length > 0 ? (open ? '▾ ' : '▸ ') : ''}
            {node.name}
          </Text>
          <Text style={[styles.level, { color }]}>
            {node.masteryScore === null ? LEVEL_LABEL.unassessed : `${Math.round(node.masteryScore)} · ${LEVEL_LABEL[node.level]}`}
          </Text>
        </View>
        <View style={styles.barTrack}>
          <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: color, opacity: 0.4 + 0.6 * node.confidence }]} />
        </View>
        {open ? (
          <View style={styles.detail}>
            {node.description ? <Text style={styles.desc}>{node.description}</Text> : null}
            <Text style={styles.hint}>{confidenceHint(node)}</Text>
            {node.trend.length > 0 ? (
              <Text style={styles.hint}>
                近 30 天：{node.trend.map((p) => `${p.date.slice(5)} ${Math.round(p.score)}`).join(' → ')}
              </Text>
            ) : null}
          </View>
        ) : null}
      </Pressable>
      {open ? node.children.map((c) => <NodeRow key={c.id} node={c} depth={depth + 1} />) : null}
    </View>
  );
}

export default function Profile() {
  const student = useStudentStore((s) => s.student);
  const [subject, setSubject] = useState<Subject>('chinese');
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      if (!student) return;
      setLoading(true);
      setError(null);
      try {
        setProfile(await api.studentProfile(student.id, subject));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, [student, subject]);

  if (!student) return null;

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '能力档案' }} />
      <SubjectToggle value={subject} onChange={setSubject} />
      {loading ? (
        <ActivityIndicator />
      ) : error ? (
        <Text style={styles.error}>{error}</Text>
      ) : (
        <ScrollView>
          {profile?.roots.map((n) => <NodeRow key={n.id} node={n} depth={0} />)}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, backgroundColor: '#fff', gap: 12 },
  error: { fontSize: 14, color: '#dc2626' },
  row: { paddingVertical: 10, paddingRight: 12, borderBottomWidth: 1, borderBottomColor: '#eee', gap: 6 },
  rowHead: { flexDirection: 'row', justifyContent: 'space-between' },
  name: { fontSize: 17, fontWeight: '600' },
  level: { fontSize: 14, fontWeight: '600' },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: '#f3f4f6', overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  detail: { gap: 2 },
  desc: { fontSize: 13, color: '#444' },
  hint: { fontSize: 12, color: '#666' },
});
