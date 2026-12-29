import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import {
  MATH_LEVEL_LABEL,
  MATH_WORKSHEET_ITEM_COUNT,
  type MathMark,
  type MathMarkOutcome,
  type MathTemplateFallback,
  type MathWorksheet,
  type MathWorksheetItem,
} from '@syq/shared';
import { api } from '../../../lib/api';
import { errorMessage } from '../../../lib/error-message';

const OUTCOMES: Array<{ value: MathMarkOutcome; label: string; color: string }> = [
  { value: 'correct', label: '做对', color: '#16a34a' },
  { value: 'hinted', label: '提示后会', color: '#f59e0b' },
  { value: 'wrong', label: '做错', color: '#dc2626' },
  { value: 'cannot', label: '不会', color: '#6b7280' },
];

type Draft = { outcome: MathMarkOutcome; givenAnswer: string };

type PrintUrls = { questions: string | null; answers: string | null };

function toMark(itemId: string, draft: Draft): MathMark {
  const givenAnswer = draft.givenAnswer.trim();
  return {
    itemId,
    outcome: draft.outcome,
    ...(draft.outcome === 'wrong' && givenAnswer !== '' ? { givenAnswer } : {}),
  };
}

export default function Worksheet() {
  const { id, missing, fallback, reason } = useLocalSearchParams<{
    id: string;
    missing?: string;
    fallback?: string;
    reason?: string;
  }>();
  const [sheet, setSheet] = useState<MathWorksheet | null>(null);
  // Resolved up front: Safari blocks window.open() that happens after an await.
  const [printUrls, setPrintUrls] = useState<PrintUrls>({ questions: null, answers: null });
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [templateFallback, setTemplateFallback] = useState<MathTemplateFallback | null>(
    fallback ? { count: Number(fallback), reason: reason ?? '' } : null,
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [data, questions, answers] = await Promise.all([
          api.mathWorksheet(id),
          api.mathPrintUrl(id, 'questions'),
          api.mathPrintUrl(id, 'answers'),
        ]);
        if (!active) return;
        setSheet(data);
        setPrintUrls({ questions, answers });
      } catch (e) {
        if (active) setError(errorMessage(e));
      }
    })();
    return () => {
      active = false;
    };
  }, [id]);

  if (!sheet) {
    return (
      <View style={styles.container}>
        <Stack.Screen options={{ title: '练习卷' }} />
        {error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator />}
      </View>
    );
  }

  const blocked = sheet.items.some((it) => it.needsReview);
  const unmarked = sheet.items.filter((it) => it.outcome === null && !it.needsReview);
  const marks = unmarked.flatMap((it) => {
    const draft = drafts[it.id];
    return draft ? [toMark(it.id, draft)] : [];
  });

  const dropDraft = (itemId: string) =>
    setDrafts(({ [itemId]: _dropped, ...rest }) => rest);

  const mutate = async (key: string, action: () => Promise<MathWorksheet>): Promise<boolean> => {
    setBusy(key);
    setError(null);
    setConfirmId(null);
    try {
      setSheet(await action());
      return true;
    } catch (e) {
      setError(errorMessage(e));
      // A rejected change usually means this screen is stale (e.g. marked on another device).
      await api.mathWorksheet(id).then(setSheet, () => undefined);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const replace = async (itemId: string) => {
    const action = async () => {
      const result = await api.replaceMathItem(id, itemId);
      setTemplateFallback(result.templateFallback ?? null);
      return result;
    };
    if (await mutate(itemId, action)) dropDraft(itemId);
  };

  const removeItem = async (itemId: string) => {
    if (await mutate(itemId, () => api.deleteMathItem(id, itemId))) dropDraft(itemId);
  };

  const save = async () => {
    if (await mutate('save', () => api.markMathWorksheet(id, marks))) setDrafts({});
  };

  const choose = (itemId: string, outcome: MathMarkOutcome) => {
    if (drafts[itemId]?.outcome === outcome) {
      dropDraft(itemId);
      return;
    }
    setDrafts((d) => ({
      ...d,
      [itemId]: { outcome, givenAnswer: d[itemId]?.givenAnswer ?? '' },
    }));
  };

  const restCorrect = () =>
    setDrafts((d) => {
      const next = { ...d };
      for (const it of unmarked) next[it.id] ??= { outcome: 'correct', givenAnswer: '' };
      return next;
    });

  const printButton = (label: string, url: string | null) => {
    const disabled = blocked || url === null;
    return (
      <Pressable
        style={[styles.printBtn, disabled && styles.off]}
        disabled={disabled}
        onPress={() => {
          if (url) void Linking.openURL(url).catch((e: unknown) => setError(errorMessage(e)));
        }}
      >
        <Text style={styles.printText}>{label}</Text>
      </Pressable>
    );
  };

  const renderMarking = (item: MathWorksheetItem) => {
    if (item.outcome !== null) {
      const saved = OUTCOMES.find((o) => o.value === item.outcome)!;
      return <Text style={[styles.saved, { color: saved.color }]}>已标注：{saved.label}</Text>;
    }
    if (item.needsReview) return null;
    const draft = drafts[item.id];
    return (
      <>
        <View style={styles.outcomes}>
          {OUTCOMES.map((o) => {
            const selected = draft?.outcome === o.value;
            return (
              <Pressable
                key={o.value}
                disabled={busy !== null}
                style={[styles.outcome, selected && { backgroundColor: o.color }]}
                onPress={() => choose(item.id, o.value)}
                accessibilityState={{ selected }}
              >
                <Text style={[styles.outcomeText, selected && styles.outcomeTextSelected]}>
                  {o.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {draft?.outcome === 'wrong' ? (
          <TextInput
            style={styles.input}
            placeholder="孩子写的答案（选填）"
            value={draft.givenAnswer}
            onChangeText={(givenAnswer) =>
              setDrafts((d) => ({ ...d, [item.id]: { outcome: 'wrong', givenAnswer } }))
            }
          />
        ) : null}
      </>
    );
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: sheet.title }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {missing ? (
          <Text style={styles.notice}>
            有 {missing} 道题没能生成，本卷不足 {MATH_WORKSHEET_ITEM_COUNT} 题。可以删掉本卷重新出。
          </Text>
        ) : null}
        {templateFallback ? (
          <Text style={styles.notice}>
            有 {templateFallback.count} 道题改用程序模板出题。原因：{templateFallback.reason}
          </Text>
        ) : null}
        <View style={styles.printRow}>
          {printButton('打印题目', printUrls.questions)}
          {printButton('打印答案', printUrls.answers)}
        </View>
        {blocked ? (
          <Text style={styles.notice}>还有 AI 出的题没核对答案，全部确认后才能打印。</Text>
        ) : null}

        {sheet.items.length === 0 ? <Text style={styles.empty}>这份卷子没有题目了</Text> : null}

        {sheet.items.map((item) => (
          <View key={item.id} style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.seq}>
                {item.seq}. {item.topicName}
              </Text>
              <Text style={styles.level}>{MATH_LEVEL_LABEL[item.difficulty]}</Text>
              {item.needsReview ? <Text style={styles.badge}>请核对答案</Text> : null}
              {busy === item.id ? <ActivityIndicator /> : null}
            </View>
            <Text style={styles.prompt}>{item.prompt}</Text>
            <Text style={styles.answer}>答案：{item.expectedAnswer}</Text>
            {item.needsReview ? <Text style={styles.solution}>解析：{item.solution}</Text> : null}

            {item.outcome === null ? (
              <View style={styles.actions}>
                {item.needsReview ? (
                  <Pressable
                    style={styles.action}
                    disabled={busy !== null}
                    onPress={() => void mutate(item.id, () => api.approveMathItem(id, item.id))}
                  >
                    <Text style={styles.confirm}>答案没问题，确认</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  style={styles.action}
                  disabled={busy !== null}
                  onPress={() => void replace(item.id)}
                >
                  <Text style={styles.link}>换一题</Text>
                </Pressable>
                {confirmId === item.id ? (
                  <>
                    <Pressable
                      style={styles.action}
                      disabled={busy !== null}
                      onPress={() => void removeItem(item.id)}
                    >
                      <Text style={styles.danger}>确认删除</Text>
                    </Pressable>
                    <Pressable style={styles.action} onPress={() => setConfirmId(null)}>
                      <Text style={styles.link}>取消</Text>
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    style={styles.action}
                    disabled={busy !== null}
                    onPress={() => setConfirmId(item.id)}
                  >
                    <Text style={styles.danger}>删除</Text>
                  </Pressable>
                )}
              </View>
            ) : null}

            {renderMarking(item)}
          </View>
        ))}
      </ScrollView>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {unmarked.length > 0 ? (
        <View style={styles.footer}>
          <Pressable
            style={[styles.restBtn, busy !== null && styles.off]}
            disabled={busy !== null}
            onPress={restCorrect}
          >
            <Text style={styles.restText}>其余全对</Text>
          </Pressable>
          <Pressable
            style={[styles.saveBtn, (marks.length === 0 || busy !== null) && styles.off]}
            disabled={marks.length === 0 || busy !== null}
            onPress={() => void save()}
          >
            <Text style={styles.saveText}>
              {busy === 'save' ? '保存中…' : `保存标注（${marks.length}）`}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, backgroundColor: '#fff', gap: 12 },
  content: { gap: 12, paddingBottom: 12 },
  notice: {
    fontSize: 14,
    color: '#92400e',
    backgroundColor: '#fef3c7',
    padding: 10,
    borderRadius: 8,
  },
  printRow: { flexDirection: 'row', gap: 12 },
  printBtn: {
    flex: 1,
    padding: 14,
    borderRadius: 10,
    backgroundColor: '#2563eb',
    alignItems: 'center',
  },
  printText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  empty: { fontSize: 16, color: '#666', textAlign: 'center', marginTop: 24 },
  card: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, gap: 8 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  seq: { fontSize: 14, fontWeight: '600', color: '#555' },
  badge: {
    fontSize: 12,
    color: '#b91c1c',
    backgroundColor: '#fee2e2',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  level: {
    fontSize: 12,
    color: '#92400e',
    backgroundColor: '#fef3c7',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  prompt: { fontSize: 18 },
  answer: { fontSize: 14, color: '#555' },
  solution: { fontSize: 13, color: '#666' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  action: { minHeight: 44, justifyContent: 'center' },
  confirm: { fontSize: 15, color: '#16a34a', fontWeight: '600' },
  link: { fontSize: 15, color: '#2563eb' },
  danger: { fontSize: 15, color: '#dc2626' },
  saved: { fontSize: 15, fontWeight: '600' },
  outcomes: { flexDirection: 'row', gap: 8 },
  outcome: {
    flex: 1,
    minHeight: 44,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  outcomeText: { fontSize: 15, color: '#333' },
  outcomeTextSelected: { color: '#fff', fontWeight: '600' },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 10, fontSize: 16 },
  error: { fontSize: 14, color: '#dc2626' },
  footer: { flexDirection: 'row', gap: 12 },
  restBtn: {
    paddingHorizontal: 20,
    padding: 14,
    borderRadius: 10,
    backgroundColor: '#e5e7eb',
    alignItems: 'center',
  },
  restText: { fontSize: 16, fontWeight: '600' },
  saveBtn: {
    flex: 1,
    padding: 14,
    borderRadius: 10,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
  },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  off: { opacity: 0.4 },
});
