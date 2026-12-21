import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { type Href, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { DiagnosisProbe, ErrorType, ProbeOutcome } from '@syq/shared';
import { useDiagnosisStore } from '../../store/diagnosis';

const ERROR_TYPE_LABEL: Record<ErrorType, string> = {
  concept: '概念',
  method: '方法',
  reasoning: '推理',
  calculation: '计算',
  reading: '审题',
  transfer: '迁移',
  unknown: '未知',
};
const ERROR_TYPES = Object.keys(ERROR_TYPE_LABEL) as ErrorType[];

const OUTCOMES: { value: ProbeOutcome; label: string }[] = [
  { value: 'got_it', label: '会' },
  { value: 'partial', label: '部分' },
  { value: 'no', label: '不会' },
];
const OUTCOME_LABEL: Record<ProbeOutcome, string> = { got_it: '会', partial: '部分', no: '不会' };

function ProbeCards({ probes }: { probes: DiagnosisProbe[] }) {
  const submitProbe = useDiagnosisStore((s) => s.submitProbe);
  const open = probes.filter((p) => p.outcome === null);
  const [picked, setPicked] = useState<Record<string, ProbeOutcome>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const ready = open.every((p) => picked[p.id]);

  const submit = async () => {
    setSending(true);
    // Sequential: the server resumes the agent only when the last open probe is answered.
    for (const p of open) {
      const outcome = picked[p.id];
      if (outcome) await submitProbe(p.id, outcome, notes[p.id]?.trim());
    }
    setSending(false);
  };

  return (
    <>
      <Text style={styles.hint}>请家长口头问孩子下面的问题，再按孩子的表现选择。</Text>
      {probes.map((p) => (
        <View key={p.id} style={styles.card}>
          <Text style={styles.question}>{p.question}</Text>
          {p.outcome ? (
            <Text style={styles.answered}>已记录：{OUTCOME_LABEL[p.outcome]}</Text>
          ) : (
            <>
              <View style={styles.btnRow}>
                {OUTCOMES.map((o) => (
                  <Pressable
                    key={o.value}
                    style={[styles.choice, picked[p.id] === o.value && styles.choiceOn]}
                    onPress={() => setPicked((prev) => ({ ...prev, [p.id]: o.value }))}
                  >
                    <Text style={[styles.choiceText, picked[p.id] === o.value && styles.choiceTextOn]}>
                      {o.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                style={styles.note}
                placeholder="备注（可选）"
                value={notes[p.id] ?? ''}
                onChangeText={(t) => setNotes((prev) => ({ ...prev, [p.id]: t }))}
                multiline
              />
            </>
          )}
        </View>
      ))}
      {open.length > 0 ? (
        <Pressable
          style={[styles.primary, (!ready || sending) && styles.disabled]}
          disabled={!ready || sending}
          onPress={() => void submit()}
        >
          <Text style={styles.primaryText}>{sending ? '提交中…' : '提交'}</Text>
        </Pressable>
      ) : null}
    </>
  );
}

function CorrectionPanel() {
  const { detail, candidates, correct } = useDiagnosisStore();
  const [editing, setEditing] = useState(false);
  if (!detail) return null;

  if (!editing) {
    return (
      <Pressable style={styles.secondary} onPress={() => setEditing(true)}>
        <Text style={styles.secondaryText}>纠正</Text>
      </Pressable>
    );
  }

  const apply = async (body: Parameters<typeof correct>[0]) => {
    await correct(body);
    setEditing(false);
  };

  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>改错误类型</Text>
      <View style={styles.wrapRow}>
        {ERROR_TYPES.map((t) => (
          <Pressable key={t} style={styles.chip} onPress={() => void apply({ errorType: t })}>
            <Text style={styles.chipText}>{ERROR_TYPE_LABEL[t]}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.sectionTitle}>改知识点</Text>
      <View style={styles.wrapRow}>
        {candidates.map((k) => (
          <Pressable key={k.id} style={styles.chip} onPress={() => void apply({ knowledgePointId: k.id })}>
            <Text style={styles.chipText}>{k.name}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable style={styles.secondary} onPress={() => setEditing(false)}>
        <Text style={styles.secondaryText}>取消</Text>
      </Pressable>
    </View>
  );
}

export default function DiagnosisScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { detail, candidates, error, watch, unwatch, markVariant, retry } = useDiagnosisStore();

  useEffect(() => {
    if (id) watch(id);
    return unwatch;
  }, [id, watch, unwatch]);

  const status = detail?.session.status;
  const kpId = detail?.parentCorrection?.knowledgePointId ?? detail?.session.knowledgePointId ?? null;
  const kpName = candidates.find((k) => k.id === kpId)?.name ?? kpId ?? '—';
  const errorType = detail?.parentCorrection?.errorType ?? detail?.session.errorType ?? null;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: '诊断' }} />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {!detail ? (
        error ? null : <ActivityIndicator style={styles.spinner} />
      ) : status === 'running' ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
          <Text style={styles.big}>正在分析…</Text>
        </View>
      ) : status === 'awaiting_parent' ? (
        <ProbeCards probes={detail.probes} />
      ) : status === 'failed' ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>诊断失败</Text>
          <Text style={styles.body}>{detail.session.errorMessage ?? '未知错误'}</Text>
          <Pressable
            style={styles.primary}
            onPress={() =>
              void retry().then((next) => {
                if (next) router.replace(`/diagnosis/${next}` as Href);
              })
            }
          >
            <Text style={styles.primaryText}>重试</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>结论</Text>
            <Text style={styles.big}>知识点：{kpName}</Text>
            <Text style={styles.body}>错误类型：{errorType ? ERROR_TYPE_LABEL[errorType] : '—'}</Text>
            {detail.parentCorrection ? <Text style={styles.answered}>已按家长订正显示</Text> : null}
            {detail.session.parentSummary ? (
              <Text style={styles.body}>{detail.session.parentSummary}</Text>
            ) : null}
          </View>

          {detail.probes.some((p) => p.outcome) ? (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>依据</Text>
              {detail.probes
                .filter((p) => p.outcome)
                .map((p) => (
                  <Text key={p.id} style={styles.body}>
                    {p.question} → {p.outcome ? OUTCOME_LABEL[p.outcome] : ''}
                    {p.parentNote ? `（${p.parentNote}）` : ''}
                  </Text>
                ))}
            </View>
          ) : null}

          <CorrectionPanel />

          {detail.variants.length > 0 ? (
            <>
              <Text style={styles.sectionTitle}>变式练习（让孩子写在纸上，家长批对错）</Text>
              {detail.variants.map((v) => (
                <View key={v.id} style={styles.card}>
                  <Text style={styles.question}>{v.prompt}</Text>
                  <Text style={styles.body}>参考答案：{v.expectedAnswer}</Text>
                  {v.outcome ? (
                    <Text style={styles.answered}>{v.outcome === 'correct' ? '✓ 做对了' : '✗ 做错了'}</Text>
                  ) : (
                    <View style={styles.btnRow}>
                      <Pressable style={styles.choice} onPress={() => void markVariant(v.id, 'correct')}>
                        <Text style={styles.choiceText}>对</Text>
                      </Pressable>
                      <Pressable style={styles.choice} onPress={() => void markVariant(v.id, 'wrong')}>
                        <Text style={styles.choiceText}>错</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              ))}
            </>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 16, backgroundColor: '#fff', flexGrow: 1 },
  spinner: { marginTop: 40 },
  center: { alignItems: 'center', gap: 16, marginTop: 60 },
  error: { color: '#dc2626', fontSize: 14 },
  hint: { fontSize: 16, color: '#555' },
  card: {
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    padding: 16,
    gap: 12,
  },
  sectionTitle: { fontSize: 18, fontWeight: '700' },
  question: { fontSize: 24, fontWeight: '600', lineHeight: 34 },
  big: { fontSize: 20, fontWeight: '600' },
  body: { fontSize: 16, color: '#333', lineHeight: 24 },
  answered: { fontSize: 15, color: '#16a34a' },
  btnRow: { flexDirection: 'row', gap: 12 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  choice: {
    flex: 1,
    minHeight: 56,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  choiceOn: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  choiceText: { fontSize: 20, fontWeight: '600', color: '#111' },
  choiceTextOn: { color: '#fff' },
  note: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    padding: 10,
    fontSize: 16,
    minHeight: 44,
  },
  chip: {
    minHeight: 48,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: 24,
    backgroundColor: '#dbeafe',
  },
  chipText: { fontSize: 16, color: '#1d4ed8' },
  primary: {
    minHeight: 56,
    backgroundColor: '#2563eb',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryText: { color: '#fff', fontSize: 18, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  secondary: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: '#2563eb',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryText: { color: '#2563eb', fontSize: 17, fontWeight: '600' },
});
