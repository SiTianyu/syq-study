const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const HEIC_MIME = new Set(['image/heic', 'image/heif']);

export type ImageMimeResult =
  | { ok: true; mime: string }
  | { ok: false; reason: 'heic' | 'unsupported' };

/** Normalize multipart image MIME; client should send JPEG after HEIC conversion. */
export function resolveImageMime(
  mimetype: string | undefined,
  filename: string | undefined,
): ImageMimeResult {
  const mime = (mimetype ?? '').toLowerCase().split(';')[0]!.trim();
  const name = (filename ?? '').toLowerCase();

  if (HEIC_MIME.has(mime) || name.endsWith('.heic') || name.endsWith('.heif')) {
    return { ok: false, reason: 'heic' };
  }

  if (ALLOWED_MIME.has(mime)) {
    return { ok: true, mime: mime === 'image/jpg' ? 'image/jpeg' : mime };
  }

  if (mime === '' || mime === 'application/octet-stream') {
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) {
      return { ok: true, mime: 'image/jpeg' };
    }
    if (name.endsWith('.png')) return { ok: true, mime: 'image/png' };
    if (name.endsWith('.webp')) return { ok: true, mime: 'image/webp' };
    if (name.endsWith('.gif')) return { ok: true, mime: 'image/gif' };
  }

  return { ok: false, reason: 'unsupported' };
}

export function imageMimeErrorMessage(result: Extract<ImageMimeResult, { ok: false }>): string {
  if (result.reason === 'heic') {
    return '不支持原图 HEIC：请在 App 内选图（会自动转为 JPEG）';
  }
  return '不支持的图片格式，请使用 JPEG 或 PNG';
}
