import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as ImagePickerExpo from 'expo-image-picker';
import { compressImageUriNative, compressImageWeb, isImageFile } from '../lib/image-compress';

const FILE_ACCEPT = 'image/*,.heic,.heif,image/heic,image/heif';

export interface PickedImage {
  /** Web: Blob; native: file URI */
  data: Blob | string;
  mimeType: string;
  name: string;
}

interface Props {
  onPick: (image: PickedImage) => void;
  /** Called when compression / HEIC conversion fails (web). */
  onError?: (message: string) => void;
  disabled?: boolean;
}

export function ImagePicker({ onPick, onError, disabled }: Props) {
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const emitWebFile = useCallback(
    async (file: File) => {
      setLoading(true);
      try {
        const blob = await compressImageWeb(file);
        onPick({
          data: blob,
          mimeType: 'image/jpeg',
          name: file.name.replace(/\.\w+$/, '') + '.jpg',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        onError?.(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [onPick, onError],
  );

  const pickNative = useCallback(async () => {
    const perm = await ImagePickerExpo.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePickerExpo.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
    });
    if (result.canceled || !result.assets[0]) return;
    setLoading(true);
    try {
      const uri = await compressImageUriNative(result.assets[0].uri);
      onPick({
        data: uri,
        mimeType: 'image/jpeg',
        name: 'photo.jpg',
      });
    } finally {
      setLoading(false);
    }
  }, [onPick]);

  const takePhoto = useCallback(async () => {
    const perm = await ImagePickerExpo.requestCameraPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePickerExpo.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 1,
    });
    if (result.canceled || !result.assets[0]) return;
    setLoading(true);
    try {
      const uri = await compressImageUriNative(result.assets[0].uri);
      onPick({ data: uri, mimeType: 'image/jpeg', name: 'camera.jpg' });
    } finally {
      setLoading(false);
    }
  }, [onPick]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onPaste = (e: ClipboardEvent) => {
      if (disabled || loading) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item?.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file && isImageFile(file)) {
            void emitWebFile(file).catch(() => {});
            e.preventDefault();
            break;
          }
        }
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [disabled, loading, emitWebFile]);

  if (Platform.OS === 'web') {
    return (
      <View
        style={[styles.dropZone, dragOver && styles.dropZoneActive, disabled && styles.disabled]}
        // @ts-expect-error web-only events
        onDragOver={(e: DragEvent) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          setDragOver(false);
          const file = e.dataTransfer?.files?.[0];
          if (file && isImageFile(file)) void emitWebFile(file).catch(() => {});
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept={FILE_ACCEPT}
          capture="environment"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void emitWebFile(file);
            e.target.value = '';
          }}
        />
        {loading ? (
          <ActivityIndicator />
        ) : (
          <>
            <Text style={styles.dropTitle}>上传课本或作业图片</Text>
            <Text style={styles.dropHint}>
              点击选择 · 拖拽到此处 · Cmd+V 粘贴（支持 HEIC，自动转 JPEG）
            </Text>
            <Pressable
              style={styles.pickBtn}
              disabled={disabled}
              onPress={() => inputRef.current?.click()}
            >
              <Text style={styles.pickBtnText}>选择图片</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  return (
    <View style={styles.nativeRow}>
      {loading ? (
        <ActivityIndicator />
      ) : (
        <>
          <Pressable style={styles.pickBtn} disabled={disabled} onPress={() => void takePhoto()}>
            <Text style={styles.pickBtnText}>拍照</Text>
          </Pressable>
          <Pressable style={[styles.pickBtn, styles.pickBtnAlt]} disabled={disabled} onPress={() => void pickNative()}>
            <Text style={styles.pickBtnText}>相册</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dropZone: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#d1d5db',
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fafafa',
  },
  dropZoneActive: { borderColor: '#f59e0b', backgroundColor: '#fffbeb' },
  disabled: { opacity: 0.5 },
  dropTitle: { fontSize: 18, fontWeight: '600' },
  dropHint: { fontSize: 14, color: '#6b7280', textAlign: 'center' },
  pickBtn: {
    marginTop: 8,
    backgroundColor: '#f59e0b',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  pickBtnAlt: { backgroundColor: '#6b7280' },
  pickBtnText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  nativeRow: { flexDirection: 'row', gap: 12, justifyContent: 'center' },
});
