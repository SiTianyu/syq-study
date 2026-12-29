import { Pressable, StyleSheet, Text, View } from 'react-native';
import { type Href, Link, Stack } from 'expo-router';

export default function MathHome() {
  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '数学' }} />
      <Link href={'/math/drill' as Href} asChild>
        <Pressable style={styles.card}>
          <Text style={styles.title}>🚀 速算训练营</Text>
          <Text style={styles.sub}>口诀 · 除法 · 凑整 · 巧算</Text>
        </Pressable>
      </Link>
      <Link href={'/math/worksheets' as Href} asChild>
        <Pressable style={styles.card}>
          <Text style={styles.title}>思维题 · 打印练习卷</Text>
          <Text style={styles.sub}>出卷 · 打印 · 家长批改</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 16, backgroundColor: '#fff' },
  card: { padding: 24, borderRadius: 16, backgroundColor: '#fde68a' },
  title: { fontSize: 22, fontWeight: '600' },
  sub: { fontSize: 14, color: '#555', marginTop: 4 },
});
