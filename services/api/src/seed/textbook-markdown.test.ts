import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { flattenChars, parseTextbookMarkdown } from './textbook-markdown.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const SAMPLE = `# 语文二年级上册 生字表

> 人教版（PEP）义务教育教科书
> 数据来源：NotebookLM 从原版教材提取

## 第一单元

### 课文1 小蝌蚪找妈妈

| 生字 | 组词 |
|------|------|
| 两 | 两个、两天、两条 |
| 哪 | 哪里、哪个、哪儿 |

### 识字1 场景歌

| 生字 | 组词 |
|------|------|
| 帆 | 帆船、一帆风顺 |

## 第二单元

### 课文2 我是什么

| 生字 | 组词 |
|------|------|
| 变 | 变成、变化 |
`;

describe('parseTextbookMarkdown', () => {
  it('groups chars by 单元 and records 课 headings', () => {
    const units = parseTextbookMarkdown(SAMPLE);

    expect(units).toHaveLength(2);
    expect(units[0]!.unit).toBe(1);
    expect(units[0]!.lessons).toEqual(['课文1 小蝌蚪找妈妈', '识字1 场景歌']);
    expect(units[0]!.chars.map((c) => c.char)).toEqual(['两', '哪', '帆']);
    expect(units[1]!.unit).toBe(2);
    expect(units[1]!.chars.map((c) => c.char)).toEqual(['变']);
  });

  it('splits 组词 on 、and attaches the owning 课', () => {
    const [first] = parseTextbookMarkdown(SAMPLE);
    const char = first!.chars[0]!;

    expect(char.words).toEqual(['两个', '两天', '两条']);
    expect(char.lesson).toBe('课文1 小蝌蚪找妈妈');
    expect(char.unit).toBe(1);
  });

  it('skips the table header and separator rows', () => {
    const chars = flattenChars(parseTextbookMarkdown(SAMPLE));

    expect(chars.map((c) => c.char)).not.toContain('生字');
    expect(chars).toHaveLength(4);
  });

  it('ignores rows whose first cell is not a single char', () => {
    const units = parseTextbookMarkdown(`## 第一单元

### 课文1 测试

| 生字 | 组词 |
|------|------|
| 两个 | 忽略 |
| 两 | 两个 |
`);

    expect(units[0]!.chars.map((c) => c.char)).toEqual(['两']);
  });
});

// The committed sources are the real input to build-grade2.ts; assert the shape
// the official 写字表 has, so a bad re-download fails loudly instead of silently
// seeding a partial 生字表.
describe.each([
  ['grade2-first.md', 8, 28, 250],
  ['grade2-second.md', 8, 29, 250],
])('%s', (file, expectedUnits, expectedLessons, expectedChars) => {
  const units = parseTextbookMarkdown(
    readFileSync(resolve(__dirname, 'sources', file), 'utf8'),
  );

  it(`has ${expectedUnits} 单元 and ${expectedLessons} 课`, () => {
    expect(units).toHaveLength(expectedUnits);
    expect(units.flatMap((u) => u.lessons)).toHaveLength(expectedLessons);
    expect(units.map((u) => u.unit)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it(`has ${expectedChars} unique 生字, each with 组词`, () => {
    const chars = flattenChars(units);

    expect(chars).toHaveLength(expectedChars);
    expect(new Set(chars.map((c) => c.char)).size).toBe(expectedChars);
    expect(chars.filter((c) => c.words.length === 0)).toEqual([]);
  });
});
