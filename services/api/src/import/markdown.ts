import type { ImportCharEntry } from '@syq/shared';
import { normalizePinyin } from './pinyin.js';

export interface MarkdownParseResult {
  grade: number;
  term: 'first' | 'second';
  unit: number;
  title?: string;
  entries: ImportCharEntry[];
}

const HEADER_RE =
  /^#\s*(?<grade>[一二三四五六1-6])年级\s*(?:(?<term>上|下|第一|第二)(?:册)?)?\s*(?:第\s*(?<unit>\d+)\s*(?:课|单元))?/u;

const CHAR_LINE_RE =
  /^[-*•]?\s*字\s+(?<pinyin>[^\s（(]+)\s*[（(](?<char>[^）)]+)[）)]\s*[：:]\s*(?<words>.+)$/u;

const CHAR_LINE_ALT_RE =
  /^[-*•]?\s*字\s+(?<char>[^\s（(]+)\s+(?<pinyin>[^\s：:]+)\s*[：:]\s*(?<words>.+)$/u;

const GRADE_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
};

function parseWords(raw: string): string[] {
  return raw
    .split(/[,，、;；\s]+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);
}

function parseHeader(line: string): Partial<MarkdownParseResult> | null {
  const m = HEADER_RE.exec(line.trim());
  if (!m?.groups) return null;
  const g = m.groups.grade ?? '1';
  const grade = GRADE_MAP[g] ?? (Number(g) || 1);
  const termRaw = m.groups.term ?? '';
  const term: 'first' | 'second' =
    termRaw === '下' || termRaw === '第二' || termRaw === '2' ? 'second' : 'first';
  const unit = m.groups.unit ? Number(m.groups.unit) : 1;
  return { grade, term, unit, title: line.trim().slice(1).trim() };
}

function parseCharLine(line: string, unit: number): ImportCharEntry | null {
  const trimmed = line.trim();
  let m = CHAR_LINE_RE.exec(trimmed);
  if (m?.groups) {
    const { char, pinyin, words } = m.groups;
    return {
      char: char!.trim(),
      pinyin: normalizePinyin(pinyin!.trim()),
      words: parseWords(words!),
      unit,
    };
  }
  m = CHAR_LINE_ALT_RE.exec(trimmed);
  if (m?.groups) {
    const { char, pinyin, words } = m.groups;
    return {
      char: char!.trim(),
      pinyin: normalizePinyin(pinyin!.trim()),
      words: parseWords(words!),
      unit,
    };
  }
  return null;
}

export interface ParseMarkdownOptions {
  defaultGrade?: number;
  defaultTerm?: 'first' | 'second';
  defaultUnit?: number;
}

/** Parse convention Markdown into import entries. */
export function parseMarkdown(
  text: string,
  options: ParseMarkdownOptions = {},
): MarkdownParseResult {
  const lines = text.split(/\r?\n/);
  let grade = options.defaultGrade ?? 1;
  let term: 'first' | 'second' = options.defaultTerm ?? 'first';
  let unit = options.defaultUnit ?? 1;
  let title: string | undefined;
  const entries: ImportCharEntry[] = [];

  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('//')) continue;

    const header = parseHeader(t);
    if (header) {
      if (header.grade != null) grade = header.grade;
      if (header.term) term = header.term;
      if (header.unit != null) unit = header.unit;
      title = header.title;
      continue;
    }

    const entry = parseCharLine(t, unit);
    if (entry && entry.char.length === 1) {
      entries.push(entry);
    }
  }

  const result: MarkdownParseResult = { grade, term, unit, entries };
  if (title) result.title = title;
  return result;
}
