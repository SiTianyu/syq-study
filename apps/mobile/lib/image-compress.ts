import { Platform } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

const MAX_EDGE = 1280;
const JPEG_QUALITY = 0.85;

/** Resize image blob/file for upload (web). */
export async function compressImageWeb(file: File | Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas not supported');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('compress failed'))),
      'image/jpeg',
      JPEG_QUALITY,
    );
  });
}

export async function compressImageUriNative(uri: string): Promise<string> {
  if (Platform.OS === 'web') return uri;
  const info = await manipulateAsync(uri, [], { format: SaveFormat.JPEG });
  const max = Math.max(info.width, info.height);
  if (max <= MAX_EDGE) return info.uri;
  const scale = MAX_EDGE / max;
  const resized = await manipulateAsync(
    info.uri,
    [{ resize: { width: Math.round(info.width * scale), height: Math.round(info.height * scale) } }],
    { compress: JPEG_QUALITY, format: SaveFormat.JPEG },
  );
  return resized.uri;
}
