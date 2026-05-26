import { describe, expect, it } from 'vitest';
import { parseMarkdown } from './markdown.js';

const SAMPLE = `# 一年级 下册 第5课
- 字 chī（吃）：吃饭, 好吃, 吃水
- 字 jǐng（井）：水井, 井水, 井口
`;

describe('parseMarkdown', () => {
  it('parses header and char lines', () => {
    const r = parseMarkdown(SAMPLE);
    expect(r.grade).toBe(1);
    expect(r.term).toBe('second');
    expect(r.unit).toBe(5);
    expect(r.entries).toHaveLength(2);
    expect(r.entries[0]).toMatchObject({ char: '吃', words: ['吃饭', '好吃', '吃水'] });
    expect(r.entries[0]!.pinyin).toBe('chī');
    expect(r.entries[1]!.char).toBe('井');
  });

  it('uses defaults when no header', () => {
    const r = parseMarkdown('- 字 tiān（天）：天空');
    expect(r.grade).toBe(1);
    expect(r.term).toBe('first');
    expect(r.entries[0]!.char).toBe('天');
  });
});
