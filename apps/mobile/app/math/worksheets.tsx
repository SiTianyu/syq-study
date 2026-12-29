import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { type Href, Stack, useFocusEffect, useRouter } from 'expo-router';
import type { MathWorksheetSummary } from '@syq/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/error-message';
import { useStudentStore } from '../../store/student';

export default function MathWorksheets() {
  const router = useRouter();
  const student = useStudentStore((s) => s.student);
  const [sheets, setSheets] = useState<MathWorksheetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Alert.alert is a no-op on web, so deletion is confirmed inline.
  const [confirmId, setConfirmId] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        if (!student) return;
        setError(null);
        try {
          const data = await api.mathWorksheets(student.id);
          if (active) setSheets(data);
        } catch (e) {
          if (active) setError(errorMessage(e));
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => {
        active = false;
      };
    }, [student]),
  );

  if (!student) return null;

  const remove = async (id: string) => {
    setError(null);
    setConfirmId(null);
    try {
      await api.deleteMathWorksheet(id);
      setSheets((list) => list.filter((s) => s.id !== id));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '数学思维题' }} />

      <Pressable style={styles.newBtn} onPress={() => router.push('/math/new' as Href)}>
        <Text style={styles.newText}>出一份新卷</Text>
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading ? (
        <ActivityIndicator style={styles.spinner} />
      ) : (
        <FlatList
          data={sheets}
          keyExtractor={(s) => s.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={error ? null : <Text style={styles.empty}>还没有练习卷</Text>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Pressable
                style={styles.rowBody}
                onPress={() => router.push(`/math/worksheet/${item.id}` as Href)}
              >
                <Text style={styles.title}>{item.title}</Text>
                <Text style={styles.sub}>
                  {new Date(item.createdAt).toLocaleDateString('zh-CN')} · 已标注 {item.markedCount}/
                  {item.itemCount}
                </Text>
              </Pressable>
              {item.markedCount > 0 ? null : confirmId === item.id ? (
                <>
                  <Pressable style={styles.action} onPress={() => void remove(item.id)}>
                    <Text style={styles.danger}>确认删除</Text>
                  </Pressable>
                  <Pressable style={styles.action} onPress={() => setConfirmId(null)}>
                    <Text style={styles.cancel}>取消</Text>
                  </Pressable>
                </>
              ) : (
                <Pressable style={styles.action} onPress={() => setConfirmId(item.id)}>
                  <Text style={styles.danger}>删除</Text>
                </Pressable>
              )}
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, backgroundColor: '#fff', gap: 12 },
  newBtn: { backgroundColor: '#f59e0b', padding: 14, borderRadius: 10, alignItems: 'center' },
  newText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { fontSize: 14, color: '#dc2626' },
  spinner: { marginTop: 24 },
  empty: { fontSize: 16, color: '#666', textAlign: 'center', marginTop: 40 },
  list: { gap: 12, paddingBottom: 24 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  rowBody: { flex: 1, gap: 4 },
  title: { fontSize: 16, fontWeight: '600' },
  sub: { fontSize: 13, color: '#666' },
  action: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' },
  danger: { fontSize: 15, color: '#dc2626', fontWeight: '600' },
  cancel: { fontSize: 15, color: '#2563eb' },
});
