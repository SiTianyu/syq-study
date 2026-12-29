import type { Subject } from '@syq/shared';
import type { DB } from '../db/connection.js';

const QUESTION_TYPE_LABEL: Record<string, string> = {
  drill: '速算',
  'word-formation': '组词',
  'fill-blank': '填空',
  sentence: '造句',
  dictation: '听写',
  'pinyin-to-char': '拼音写字',
  reading: '阅读',
  'oral-calc': '口算',
  compare: '比大小',
  'picture-equation': '看图列式',
  'word-problem': '解决问题',
  thinking: '思维拓展',
  other: '其他',
};

const SUBJECTS: readonly Subject[] = ['chinese', 'math'];

/** Parse a user-supplied subject; undefined/empty defaults to chinese, junk → null. */
export function parseSubject(raw: string | undefined): Subject | null {
  if (raw === undefined || raw === '') return 'chinese';
  return SUBJECTS.find((s) => s === raw) ?? null;
}

/** Look up a char_id for a single glyph in the given grade/term, or null. */
export function resolveCharId(
  db: DB,
  glyph: string | undefined,
  grade: number,
  term: 'first' | 'second',
): string | null {
  if (!glyph || [...glyph].length !== 1) return null;
  const row = db
    .prepare('SELECT id FROM chars WHERE char = ? AND grade = ? AND term = ?')
    .get(glyph, grade, term) as { id: string } | undefined;
  return row?.id ?? null;
}

/** A short, human-readable title combining the question type label with the prompt. */
export function questionTitle(questionType: string, prompt: string): string {
  const label = QUESTION_TYPE_LABEL[questionType] ?? questionType;
  const short = prompt.length > 24 ? `${prompt.slice(0, 24)}…` : prompt;
  return `${label}：${short}`;
}
