import { describe, expect, it } from 'vitest';
import { normalizePinyin, normalizeSyllable, pinyinEqual, stripTones } from './pinyin.js';

describe('normalizeSyllable', () => {
  it('converts numeric tone to marks', () => {
    expect(normalizeSyllable('chi1')).toBe('chī');
    expect(normalizeSyllable('jing3')).toBe('jǐng');
  });

  it('keeps existing tone marks', () => {
    expect(normalizeSyllable('tiān')).toBe('tiān');
  });
});

describe('normalizePinyin', () => {
  it('normalizes multi-syllable', () => {
    expect(normalizePinyin('chi1 jing3')).toBe('chī jǐng');
  });
});

describe('pinyinEqual', () => {
  it('treats numeric and marks as equal', () => {
    expect(pinyinEqual('chi1', 'chī')).toBe(true);
  });
});

describe('stripTones', () => {
  it('removes tone marks', () => {
    expect(stripTones('tiān')).toBe('tian');
  });
});
