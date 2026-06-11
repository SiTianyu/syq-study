import { Platform } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import heic2any from 'heic2any';

const MAX_EDGE = 1280;
const JPEG_QUALITY = 0.85;
const JPEG_MIME = 'image/jpeg';

function asJpegBlob(blob: Blob): Blob {
  if (blob.type === JPEG_MIME) return blob;
  return new Blob([blob], { type: JPEG_MIME });
}

function isHeicFile(file: File | Blob): boolean {
  const type = (file instanceof File ? file.type : '').toLowerCase();
  const name = (file instanceof File ? file.name : '').toLowerCase();
  return (
    type === 'image/heic' ||
    type === 'image/heif' ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

/** Web: accept by MIME or extension (macOS drag often has empty type). */
export function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(heic|heif|jpe?g|png|webp|gif|bmp)$/i.test(file.name);
}

function canvasToJpegBlob(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): Promise<Blob> {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas not supported');
  draw(ctx, w, h);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(asJpegBlob(blob)) : reject(new Error('compress failed'))),
      'image/jpeg',
      JPEG_QUALITY,
    );
  });
}

/** Safari/WebKit often decodes iPhone HEIC via createImageBitmap. */
async function heicViaCreateImageBitmap(file: File | Blob): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const blob = await canvasToJpegBlob(bitmap.width, bitmap.height, (ctx, w, h) => {
      ctx.drawImage(bitmap, 0, 0, w, h);
    });
    bitmap.close();
    return blob;
  } catch {
    return null;
  }
}

/** Fallback: <img> + canvas (WebKit). */
async function heicViaImageElement(file: File | Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('img decode failed'));
      el.src = url;
    });
    return await canvasToJpegBlob(img.naturalWidth, img.naturalHeight, (ctx, w, h) => {
      ctx.drawImage(img, 0, 0, w, h);
    });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Chrome/Firefox: libheif 1.21+ via heic-to (lazy chunk, web only). */
async function heicViaHeicTo(file: File | Blob): Promise<Blob | null> {
  if (Platform.OS !== 'web') return null;
  try {
    const { heicTo } = await import('heic-to');
    const out = await heicTo({ blob: file, type: 'image/jpeg', quality: JPEG_QUALITY });
    return asJpegBlob(out);
  } catch {
    return null;
  }
}

async function heicViaHeic2any(file: File | Blob): Promise<Blob | null> {
  try {
    const out = await heic2any({ blob: file, toType: 'image/jpeg', quality: JPEG_QUALITY });
    const blob = Array.isArray(out) ? out[0] : out;
    if (!blob) return null;
    return asJpegBlob(blob as Blob);
  } catch {
    return null;
  }
}

/** HEIC → JPEG: WebKit native → heic-to (WASM) → heic2any fallback. */
async function heicToJpeg(file: File | Blob): Promise<Blob> {
  const nativeBitmap = await heicViaCreateImageBitmap(file);
  if (nativeBitmap) return nativeBitmap;

  const nativeImg = await heicViaImageElement(file);
  if (nativeImg) return nativeImg;

  const viaHeicTo = await heicViaHeicTo(file);
  if (viaHeicTo) return viaHeicTo;

  const viaLib = await heicViaHeic2any(file);
  if (viaLib) return viaLib;

  throw new Error(
    '无法转换此 HEIC（当前浏览器不支持该格式）。请在「照片」中分享/导出为 JPEG 后重试。',
  );
}

async function toDecodableBlob(file: File | Blob): Promise<Blob> {
  if (isHeicFile(file)) {
    return heicToJpeg(file);
  }
  try {
    const probe = await createImageBitmap(file);
    probe.close();
    return file;
  } catch (probeErr) {
    if (!isHeicFile(file)) {
      throw probeErr;
    }
    return heicToJpeg(file);
  }
}

/** Resize image blob/file for upload (web). */
export async function compressImageWeb(file: File | Blob): Promise<Blob> {
  const decodable = await toDecodableBlob(file);
  const bitmap = await createImageBitmap(decodable);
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
      (blob) => (blob ? resolve(asJpegBlob(blob)) : reject(new Error('compress failed'))),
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
