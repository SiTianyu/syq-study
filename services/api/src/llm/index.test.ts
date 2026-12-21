import { describe, expect, it } from 'vitest';
import { gradeCacheKey, questionsCacheKey } from './index.js';

describe('cache keys', () => {
  const image = Buffer.from('same-image');

  it('differ by subject for the same image', () => {
    expect(gradeCacheKey(image, 1, 'first', 'chinese')).not.toBe(
      gradeCacheKey(image, 1, 'first', 'math'),
    );
    expect(questionsCacheKey(image, 1, 'first', 'chinese')).not.toBe(
      questionsCacheKey(image, 1, 'first', 'math'),
    );
  });

  it('are stable for identical inputs', () => {
    expect(gradeCacheKey(image, 1, 'first', 'math')).toBe(gradeCacheKey(image, 1, 'first', 'math'));
  });
});
