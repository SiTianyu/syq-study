import { Pressable, StyleSheet, Text, View } from 'react-native';
import { type Href, Link, Stack } from 'expo-router';

export default function PracticeSubject() {
  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '选择学科' }} />
      <Link href="/practice/chinese" asChild>
        <Pressable style={styles.card}>
          <Text style={styles.title}>语文</Text>
          <Text style={styles.sub}>拼音 · 组词 · 填空 · 同音字</Text>
        </Pressable>
      </Link>
      <Link href={'/english' as Href} asChild>
        <Pressable style={styles.card}>
          <Text style={styles.title}>英语</Text>
          <Text style={styles.sub}>单词消消乐 · 单词库</Text>
        </Pressable>
      </Link>
      <View style={[styles.card, styles.disabled]} accessibilityState={{ disabled: true }}>
        <Text style={styles.title}>数学</Text>
        <Text style={styles.sub}>敬请期待</Text>
      </View>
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
