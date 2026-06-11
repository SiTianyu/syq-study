import { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { type Href, Stack, useRouter } from 'expo-router';
import { ImagePicker, type PickedImage } from '../../components/ImagePicker';
import { api, ApiError } from '../../lib/api';
import { useImportStore } from '../../store/import';
import { useStudentStore } from '../../store/student';

const MARKDOWN_PLACEHOLDER = `# 一年级 下册 第5课
- 字 chī（吃）：吃饭, 好吃, 吃水
- 字 jǐng（井）：水井, 井水, 井口
`;

export default function LibraryImport() {
  const router = useRouter();
  const { student } = useStudentStore();
  const { setPreview } = useImportStore();
  const [markdown, setMarkdown] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!student) return null;

  const goPreview = (preview: Awaited<ReturnType<typeof api.importMarkdown>>) => {
    setPreview(preview);
    router.push('/library/preview' as Href);
  };

  const parseMarkdown = async () => {
    if (!markdown.trim()) {
      setError('请粘贴 Markdown 文本');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const preview = await api.importMarkdown({
        text: markdown,
        grade: student.grade,
        term: student.term,
      });
      if (preview.entries.length === 0) {
        setError('未解析到生字，请检查格式');
        return;
      }
      goPreview(preview);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const onImagePicked = async (img: PickedImage) => {
    setLoading(true);
    setError(null);
    try {
      const preview = await api.extractFromImage(img, {
        grade: student.grade,
        term: student.term,
        unit: 1,
      });
      if (preview.entries.length === 0) {
        setError('未识别到生字，请换一张更清晰的图片');
        return;
      }
      goPreview(preview);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: '导入字词' }} />

      <Text style={styles.sectionTitle}>图片识别</Text>
      <Text style={styles.hint}>拍照或上传课本页，AI 提取生字后可在下一步编辑确认</Text>
      <ImagePicker
        onPick={(img) => void onImagePicked(img)}
        onError={setError}
        disabled={loading}
      />

      <Text style={[styles.sectionTitle, styles.mt]}>Markdown 文本</Text>
      <Text style={styles.hint}>按约定格式粘贴，例如：</Text>
      <TextInput
        style={styles.textArea}
        multiline
        value={markdown}
        onChangeText={setMarkdown}
        placeholder={MARKDOWN_PLACEHOLDER}
        placeholderTextColor="#9ca3af"
        textAlignVertical="top"
      />
      <Pressable
        style={[styles.button, loading && styles.buttonDisabled]}
        onPress={() => void parseMarkdown()}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>解析并预览</Text>
        )}
      </Pressable>

      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable style={styles.linkBtn} onPress={() => router.push('/library/add' as Href)}>
        <Text style={styles.linkText}>手动添加单个字 →</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, gap: 10, maxWidth: 720, alignSelf: 'center', width: '100%' },
  sectionTitle: { fontSize: 20, fontWeight: '700', marginTop: 8 },
  mt: { marginTop: 24 },
  hint: { fontSize: 14, color: '#6b7280', lineHeight: 20 },
  textArea: {
    minHeight: 160,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  button: {
    backgroundColor: '#f59e0b',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { color: '#b91c1c', fontSize: 14, marginTop: 8 },
  linkBtn: { marginTop: 16, alignItems: 'center' },
  linkText: { color: '#2563eb', fontSize: 15 },
});
