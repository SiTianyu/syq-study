import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { api } from '../lib/api';
import { getApiUrl, setApiUrl } from '../lib/storage';
import { useStudentStore } from '../store/student';

type Status =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'ok'; message: string }
  | { kind: 'error'; message: string };

export default function Settings() {
  const router = useRouter();
  const { student, clear, load } = useStudentStore();
  const [url, setUrl] = useState('http://localhost:3000');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    void (async () => {
      const saved = await getApiUrl();
      if (saved) setUrl(saved);
    })();
  }, []);

  const save = async (): Promise<void> => {
    const trimmed = url.trim().replace(/\/$/, '');
    if (!trimmed) {
      setStatus({ kind: 'error', message: '请填写后端地址' });
      return;
    }
    if (!/^https?:\/\//.test(trimmed)) {
      setStatus({ kind: 'error', message: '地址需要以 http:// 或 https:// 开头' });
      return;
    }
    setStatus({ kind: 'saving' });
    await setApiUrl(trimmed);
    try {
      await api.health();
      await load();
      setStatus({ kind: 'ok', message: `连接成功 · ${trimmed}` });
      router.replace('/');
    } catch (err) {
      setStatus({
        kind: 'error',
        message: `连接失败：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const reset = async (): Promise<void> => {
    await clear();
    setConfirmingReset(false);
    router.replace('/onboarding');
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: '设置' }} />

      <View style={styles.section}>
        <Text style={styles.label}>后端地址</Text>
        <Text style={styles.hint}>
          本机调试用 http://localhost:3000；真机请填 Mac/NAS 局域网 IP，例如 http://192.168.1.50:3000
        </Text>
        <TextInput
          style={styles.input}
          value={url}
          onChangeText={(t) => {
            setUrl(t);
            if (status.kind !== 'idle') setStatus({ kind: 'idle' });
          }}
          placeholder="例如 http://192.168.1.50:3000"
          placeholderTextColor="#9ca3af"
          autoCapitalize="none"
          keyboardType="url"
        />
        <Pressable
          style={[styles.button, status.kind === 'saving' && styles.buttonDisabled]}
          onPress={() => void save()}
          disabled={status.kind === 'saving'}
        >
          <Text style={styles.buttonText}>
            {status.kind === 'saving' ? '检测中…' : '保存并测试'}
          </Text>
        </Pressable>
        {status.kind === 'ok' && <Text style={styles.statusOk}>{status.message}</Text>}
        {status.kind === 'error' && <Text style={styles.statusErr}>{status.message}</Text>}
      </View>

      {student && (
        <View style={styles.section}>
          <Text style={styles.label}>当前学生</Text>
          <Text style={styles.studentLine}>
            {student.name} · {student.age} 岁 · {student.grade} 年级
          </Text>
          {!confirmingReset ? (
            <Pressable style={[styles.button, styles.danger]} onPress={() => setConfirmingReset(true)}>
              <Text style={styles.buttonText}>切换学生</Text>
            </Pressable>
          ) : (
            <View style={styles.confirmRow}>
              <Pressable
                style={[styles.button, styles.confirmBtn, styles.cancelBtn]}
                onPress={() => setConfirmingReset(false)}
              >
                <Text style={styles.buttonText}>取消</Text>
              </Pressable>
              <Pressable
                style={[styles.button, styles.confirmBtn, styles.danger]}
                onPress={() => void reset()}
              >
                <Text style={styles.buttonText}>确认清除</Text>
              </Pressable>
            </View>
          )}
          {confirmingReset && (
            <Text style={styles.note}>只清本地引用，后端数据不会删</Text>
          )}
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
  buttonDisabled: { opacity: 0.6 },
  danger: { backgroundColor: '#ef4444' },
  cancelBtn: { backgroundColor: '#9ca3af' },
  confirmRow: { flexDirection: 'row', gap: 10 },
  confirmBtn: { flex: 1 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  studentLine: { fontSize: 18 },
  statusOk: { color: '#047857', fontSize: 14 },
  statusErr: { color: '#b91c1c', fontSize: 14 },
  note: { color: '#666', fontSize: 13 },
  hint: { color: '#6b7280', fontSize: 13, lineHeight: 18 },
});
