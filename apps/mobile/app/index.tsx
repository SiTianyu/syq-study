import { useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Link, Stack, useRouter } from 'expo-router';
import { useStudentStore } from '../store/student';
import { getApiUrl } from '../lib/storage';

export default function Home() {
  const router = useRouter();
  const { student, loading, load } = useStudentStore();

  useEffect(() => {
    void (async () => {
      const url = await getApiUrl();
      if (!url) {
        router.replace('/settings');
        return;
      }
      await load();
    })();
  }, [load, router]);

  useEffect(() => {
    if (!loading && !student) {
      // No student yet — first launch flow
      router.replace('/onboarding');
    }
  }, [loading, student, router]);

  if (loading || !student) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: `${student.name}的语文` }} />
      <Text style={styles.greeting}>你好，{student.name}！</Text>
      <Text style={styles.sub}>
        {gradeLabel(student.grade, student.term)} · {student.age} 岁
      </Text>

      <Link href="/practice" asChild>
        <Pressable style={[styles.card, styles.primary]}>
          <Text style={styles.cardTitle}>开始练习</Text>
          <Text style={styles.cardSub}>抽题 · 组词 · 造句 · 同音字</Text>
        </Pressable>
      </Link>

      <Link href="/wrong-book" asChild>
        <Pressable style={styles.card}>
          <Text style={styles.cardTitle}>错题本</Text>
          <Text style={styles.cardSub}>查看做错的字，重做提高</Text>
        </Pressable>
      </Link>

      <Link href="/settings" asChild>
        <Pressable style={[styles.card, styles.secondary]}>
          <Text style={styles.cardTitle}>设置</Text>
        </Pressable>
      </Link>
    </View>
  );
}

function gradeLabel(grade: number, term: 'first' | 'second'): string {
  return `${['一', '二', '三', '四', '五', '六'][grade - 1] ?? grade}年级${term === 'first' ? '上' : '下'}册`;
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 16, backgroundColor: '#fff' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  greeting: { fontSize: 32, fontWeight: '700' },
  sub: { fontSize: 18, color: '#666', marginBottom: 8 },
  card: { padding: 24, borderRadius: 16, backgroundColor: '#f3f4f6' },
  primary: { backgroundColor: '#fde68a' },
  secondary: { backgroundColor: '#e5e7eb' },
  cardTitle: { fontSize: 22, fontWeight: '600' },
  cardSub: { fontSize: 14, color: '#555', marginTop: 4 },
});
