import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { type Href, Link, Redirect, Stack } from 'expo-router';
import { useStudentStore } from '../store/student';
import { getApiUrl } from '../lib/storage';

export default function Home() {
  const { student, loading, load } = useStudentStore();
  const [apiUrl, setApiUrl] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    void (async () => {
      const url = await getApiUrl();
      setApiUrl(url ?? null);
      if (url) await load();
    })();
  }, [load]);

  if (apiUrl === undefined || loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  if (apiUrl === null) return <Redirect href="/settings" />;
  if (!student) return <Redirect href="/onboarding" />;

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: `${student.name}的语文` }} />
      <Text style={styles.greeting}>你好，{student.name}！</Text>
      <Text style={styles.sub}>
        {gradeLabel(student.grade, student.term)} · {student.age} 岁
      </Text>

      <Link href="/practice" asChild>
        <Pressable style={styles.cardPrimary}>
          <Text style={styles.cardTitle}>开始练习</Text>
          <Text style={styles.cardSub}>抽题 · 组词 · 造句 · 同音字</Text>
        </Pressable>
      </Link>

      <Link href="/wrong-book" asChild>
        <Pressable style={styles.card}>
          <Text style={styles.cardTitle}>错题本</Text>
          <Text style={styles.cardSub}>练习与作业错题，按题复习</Text>
        </Pressable>
      </Link>

      <Link href={'/homework/check' as Href} asChild>
        <Pressable style={styles.card}>
          <Text style={styles.cardTitle}>检查作业</Text>
          <Text style={styles.cardSub}>拍照批改 · 家长确认后进错题本</Text>
        </Pressable>
      </Link>

      <Link href={'/question-bank' as Href} asChild>
        <Pressable style={styles.card}>
          <Text style={styles.cardTitle}>题库 · 录题</Text>
          <Text style={styles.cardSub}>拍照提取 · 编辑确认 · 存图备用</Text>
        </Pressable>
      </Link>

      <Link href={'/profile' as Href} asChild>
        <Pressable style={styles.card}>
          <Text style={styles.cardTitle}>能力档案</Text>
          <Text style={styles.cardSub}>各知识点掌握情况 · 红黄绿一目了然</Text>
        </Pressable>
      </Link>

      <Link href={'/library/import' as Href} asChild>
        <Pressable style={styles.card}>
          <Text style={styles.cardTitle}>字词库 · 导入</Text>
          <Text style={styles.cardSub}>拍照识别 · Markdown · 手动添加</Text>
        </Pressable>
      </Link>

      <Link href="/settings" asChild>
        <Pressable style={styles.cardSecondary}>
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
  cardPrimary: { padding: 24, borderRadius: 16, backgroundColor: '#fde68a' },
  cardSecondary: { padding: 24, borderRadius: 16, backgroundColor: '#e5e7eb' },
  cardTitle: { fontSize: 22, fontWeight: '600' },
  cardSub: { fontSize: 14, color: '#555', marginTop: 4 },
});
