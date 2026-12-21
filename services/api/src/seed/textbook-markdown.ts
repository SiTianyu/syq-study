// Parser for the committed 生字表 sources in ./sources/*.md.
//
// Those files use a different shape from the phase-2 import convention
// (`import/markdown.ts`): 单元 → 课 headings with a `| 生字 | 组词 |` table per
// 课, and no pinyin at all. Pinyin is filled in separately by
// ./build-grade2.ts. Kept pure so it can be tested without the LLM.

/** One 生字 with the 组词 the textbook pairs it with. */
export interface TextbookChar {
  char: string;
  words: string[];
  /** 单元 number this char belongs to (1-based). */
  unit: number;
  /** 课 heading text, e.g. "课文1 小蝌蚪找妈妈". Kept for traceability. */
  lesson: string;
}

export interface TextbookUnit {
  unit: number;
  /** 课 headings in source order. */
  lessons: string[];
  chars: TextbookChar[];
}

const UNIT_RE = /^##\s*第\s*(?<n>[一二三四五六七八九十]+|\d+)\s*单元/u;
const LESSON_RE = /^###\s*(?<lesson>.+?)\s*$/u;
const ROW_RE = /^\|(?<cells>.+)\|\s*$/u;

const CN_NUMERALS = '一二三四五六七八九十';

function unitNumber(raw: string): number {
  const digits = Number(raw);
  if (Number.isFinite(digits) && digits > 0) return digits;
  // 十, 十一, 十二 … are not expected in a 8-unit textbook, but handle the
  // simple cases rather than silently returning NaN.
  if (raw === '十') return 10;
  if (raw.startsWith('十')) return 10 + CN_NUMERALS.indexOf(raw[1] ?? '') + 1;
  const idx = CN_NUMERALS.indexOf(raw);
  return idx >= 0 ? idx + 1 : 0;
}

function parseWords(raw: string): string[] {
  return raw
    .split(/[、,，;；\s]+/u)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);
}

/** True for the table's header row and its `|---|---|` separator. */
function isTableFurniture(cells: string[]): boolean {
  const first = cells[0] ?? '';
  return first === '生字' || /^:?-{2,}:?$/u.test(first);
}

/**
 * Parse a 生字表 source file into units. Rows outside a 单元/课 heading pair are
 * ignored, so the file's front matter and blockquote provenance lines pass
 * through harmlessly.
 */
export function parseTextbookMarkdown(text: string): TextbookUnit[] {
  const units: TextbookUnit[] = [];
  let current: TextbookUnit | undefined;
  let lesson = '';

  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const unitMatch = UNIT_RE.exec(trimmed);
    if (unitMatch?.groups) {
      const unit = unitNumber(unitMatch.groups.n!);
      current = { unit, lessons: [], chars: [] };
      units.push(current);
      lesson = '';
      continue;
    }

    const lessonMatch = LESSON_RE.exec(trimmed);
    if (lessonMatch?.groups) {
      lesson = lessonMatch.groups.lesson!;
      if (current && !current.lessons.includes(lesson)) current.lessons.push(lesson);
      continue;
    }

    const rowMatch = ROW_RE.exec(trimmed);
    if (!rowMatch?.groups || !current) continue;

    const cells = rowMatch.groups.cells!.split('|').map((c) => c.trim());
    if (isTableFurniture(cells)) continue;

    const char = cells[0] ?? '';
    // Guard against a stray row: 生字 are always exactly one character.
    if ([...char].length !== 1) continue;

    current.chars.push({
      char,
      words: parseWords(cells[1] ?? ''),
      unit: current.unit,
      lesson,
    });
  }

  return units;
}

/** Flatten to a single char list, source order preserved. */
export function flattenChars(units: TextbookUnit[]): TextbookChar[] {
  return units.flatMap((u) => u.chars);
}
