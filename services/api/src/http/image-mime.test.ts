import { describe, expect, it } from 'vitest';
import { imageMimeErrorMessage, resolveImageMime } from './image-mime.js';

describe('resolveImageMime', () => {
  it('accepts jpeg', () => {
    expect(resolveImageMime('image/jpeg', 'homework.jpg')).toEqual({ ok: true, mime: 'image/jpeg' });
  });

  it('rejects heic', () => {
    const r = resolveImageMime('image/heic', 'photo.heic');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('heic');
  });

  it('infers jpeg from filename when mime empty', () => {
    expect(resolveImageMime('', 'homework.jpg')).toEqual({ ok: true, mime: 'image/jpeg' });
  });

  it('rejects raw heic by extension', () => {
    const r = resolveImageMime('application/octet-stream', 'x.heic');
    expect(r.ok).toBe(false);
  });
});

describe('imageMimeErrorMessage', () => {
  it('mentions app for heic', () => {
    expect(imageMimeErrorMessage({ ok: false, reason: 'heic' })).toContain('HEIC');
  });
});
