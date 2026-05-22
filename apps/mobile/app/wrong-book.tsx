import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import type { WrongAnswer } from '@syq/shared';
import { api } from '../lib/api';
import { useStudentStore } from '../store/student';

export default function WrongBook() {
  const student = useStudentStore((s) => s.student);
  const [items, setItems] = useState<WrongAnswer[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      if (!student) return;
      try {
        const data = await api.wrongAnswers(student.id);
        setItems(data);
      } finally {
        setLoading(false);
      }
    })();
  }, [student]);

  if (!student) return null;

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '错题本' }} />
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
              <Text style={styles.charId}>字 ID: {item.charId.slice(0, 6)}…</Text>
              <Text style={styles.miss}>错 {item.missCount} 次</Text>
              <Text style={styles.next}>
                下次复习: {new Date(item.nextReviewAt).toLocaleString()}
              </Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, backgroundColor: '#fff' },
  empty: { fontSize: 18, color: '#666', textAlign: 'center', marginTop: 40 },
  row: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
    gap: 4,
  },
  charId: { fontSize: 16 },
  miss: { fontSize: 14, color: '#dc2626' },
  next: { fontSize: 12, color: '#666' },
});
