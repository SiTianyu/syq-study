import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { api } from '../lib/api';
import { getApiUrl, setApiUrl } from '../lib/storage';
import { useStudentStore } from '../store/student';

export default function Settings() {
  const router = useRouter();
  const { student, clear, load } = useStudentStore();
  const [url, setUrl] = useState('');
  const [pinging, setPinging] = useState(false);

  useEffect(() => {
    void (async () => {
      const saved = await getApiUrl();
      if (saved) setUrl(saved);
    })();
  }, []);

  const save = async (): Promise<void> => {
    const trimmed = url.trim().replace(/\/$/, '');
    if (!/^https?:\/\//.test(trimmed)) {
      Alert.alert('地址需要以 http:// 或 https:// 开头');
      return;
    }
    await setApiUrl(trimmed);
    setPinging(true);
    try {
      await api.health();
      Alert.alert('连接成功');
      await load();
    } catch (err) {
      Alert.alert('连接失败', err instanceof Error ? err.message : String(err));
    } finally {
      setPinging(false);
    }
  };

  const reset = async (): Promise<void> => {
    Alert.alert('清除当前学生', '只清本地引用，不会删后端数据', [
      { text: '取消', style: 'cancel' },
      {
        text: '清除',
        style: 'destructive',
        onPress: async () => {
          await clear();
          router.replace('/onboarding');
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '设置' }} />

      <View style={styles.section}>
        <Text style={styles.label}>后端地址</Text>
        <TextInput
          style={styles.input}
          value={url}
          onChangeText={setUrl}
          placeholder="http://192.168.1.50:3000"
          autoCapitalize="none"
          keyboardType="url"
        />
        <Pressable style={styles.button} onPress={save} disabled={pinging}>
          <Text style={styles.buttonText}>{pinging ? '检测中…' : '保存并测试'}</Text>
        </Pressable>
      </View>

      {student && (
        <View style={styles.section}>
          <Text style={styles.label}>当前学生</Text>
          <Text style={styles.studentLine}>{student.name} · {student.age} 岁 · {student.grade} 年级</Text>
          <Pressable style={[styles.button, styles.danger]} onPress={reset}>
            <Text style={styles.buttonText}>切换学生</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 24, backgroundColor: '#fff' },
  section: { gap: 10 },
  label: { fontSize: 16, color: '#444' },
  input: {
    fontSize: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
  },
  button: {
    backgroundColor: '#f59e0b',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  danger: { backgroundColor: '#ef4444' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  studentLine: { fontSize: 18 },
});
