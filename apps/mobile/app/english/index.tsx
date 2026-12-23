import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { type Href, Link, Stack, useFocusEffect } from 'expo-router';
import { api } from '../../lib/api';
import { useStudentStore } from '../../store/student';

export default function EnglishHub() {
  const student = useStudentStore((s) => s.student);
  const [reviewCount, setReviewCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!student) return;
      void api
        .englishWords(student.id, 'review', 50)
        .then((w) => setReviewCount(w.length))
        .catch(() => setReviewCount(0));
    }, [student]),
  );

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '英语' }} />
      <Link href={'/english/match' as Href} asChild>
        <Pressable style={styles.card}>
          <Text style={styles.title}>游戏 · 单词消消乐</Text>
          <Text style={styles.sub}>把英文和中文配对，限时挑战</Text>
        </Pressable>
      </Link>
      {reviewCount > 0 ? (
        <Link href={'/english/match?mode=review' as Href} asChild>
          <Pressable style={styles.card}>
            <Text style={styles.title}>错词复习</Text>
            <Text style={styles.sub}>{reviewCount} 个错词待复习</Text>
          </Pressable>
        </Link>
      ) : (
        <View style={[styles.card, styles.disabled]} accessibilityState={{ disabled: true }}>
          <Text style={styles.title}>错词复习</Text>
          <Text style={styles.sub}>暂时没有错词</Text>
        </View>
      )}
      <Link href={'/english/words' as Href} asChild>
        <Pressable style={styles.card}>
          <Text style={styles.title}>单词库</Text>
          <Text style={styles.sub}>查看和添加单词</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 16, backgroundColor: '#fff' },
  card: { padding: 24, borderRadius: 16, backgroundColor: '#fde68a' },
  disabled: { backgroundColor: '#e5e7eb', opacity: 0.6 },
  title: { fontSize: 22, fontWeight: '600' },
  sub: { fontSize: 14, color: '#555', marginTop: 4 },
});
