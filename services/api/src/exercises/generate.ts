import type { Exercise, ExerciseType } from '@syq/shared';
import { nanoid } from 'nanoid';
import type { DB } from '../db/connection.js';

interface CharRow {
  id: string;
  char: string;
  pinyin: string;
  grade: number;
  term: 'first' | 'second';
  unit: number;
}

interface WordRow {
  id: string;
  text: string;
  grade: number;
  term: 'first' | 'second';
  unit: number;
}

const TYPES: readonly ExerciseType[] = [
  'pinyin-to-char',
  'word-formation',
  'fill-blank',
  'homophone',
];

function pickRandom<T>(arr: readonly T[], n: number, exclude: ReadonlySet<T> = new Set()): T[] {
  const pool = arr.filter((x) => !exclude.has(x));
  const out: T[] = [];
  const taken = new Set<number>();
  while (out.length < n && taken.size < pool.length) {
    const i = Math.floor(Math.random() * pool.length);
    if (taken.has(i)) continue;
    taken.add(i);
    const item = pool[i];
    if (item !== undefined) out.push(item);
  }
  return out;
}

export interface GenerateOptions {
  grade: number;
  term: 'first' | 'second';
  type?: ExerciseType;
  charId?: string;
}

export function generateExercise(db: DB, opts: GenerateOptions): Exercise | null {
  const type = opts.type ?? TYPES[Math.floor(Math.random() * TYPES.length)]!;

  const charRow = (
    opts.charId
      ? (db.prepare('SELECT * FROM chars WHERE id = ?').get(opts.charId) as CharRow | undefined)
      : (db
          .prepare('SELECT * FROM chars WHERE grade = ? AND term = ? ORDER BY RANDOM() LIMIT 1')
          .get(opts.grade, opts.term) as CharRow | undefined)
  );
  if (!charRow) return null;

  const distractorRows = db
    .prepare(
      'SELECT * FROM chars WHERE grade = ? AND term = ? AND id != ? ORDER BY RANDOM() LIMIT 8',
    )
    .all(charRow.grade, charRow.term, charRow.id) as CharRow[];

  const base = {
    id: nanoid(12),
    grade: charRow.grade,
    term: charRow.term,
    unit: charRow.unit,
    difficulty: 1 as const,
    charId: charRow.id,
  };

  if (type === 'pinyin-to-char') {
    const options = [charRow.char, ...distractorRows.slice(0, 3).map((r) => r.char)];
    return {
      ...base,
      type,
      prompt: { pinyin: charRow.pinyin },
      answer: { char: charRow.char },
      options: shuffle(options),
    };
  }

  if (type === 'word-formation') {
    const words = db
      .prepare(
        `SELECT w.* FROM words w
         INNER JOIN word_chars wc ON wc.word_id = w.id
         WHERE wc.char_id = ?`,
      )
      .all(charRow.id) as WordRow[];
    if (words.length === 0) return null;
    const correct = words.slice(0, Math.min(3, words.length)).map((w) => w.text);
    const distractorWords = db
      .prepare(
        `SELECT text FROM words WHERE grade = ? AND term = ? AND id NOT IN (
           SELECT word_id FROM word_chars WHERE char_id = ?
         ) ORDER BY RANDOM() LIMIT 3`,
      )
      .all(charRow.grade, charRow.term, charRow.id) as { text: string }[];
    return {
      ...base,
      type,
      prompt: { char: charRow.char },
      answer: { words: correct },
      options: shuffle([...correct, ...distractorWords.map((d) => d.text)]),
    };
  }

  if (type === 'fill-blank') {
    const word = (db
      .prepare(
        `SELECT w.text FROM words w
         INNER JOIN word_chars wc ON wc.word_id = w.id
         WHERE wc.char_id = ? LIMIT 1`,
      )
      .get(charRow.id) as { text: string } | undefined);
    const sentence = word ? `请选词填空：__ ${word.text.replace(charRow.char, '')}` : `__`;
    const blankIndex = 0;
    const options = [charRow.char, ...distractorRows.slice(0, 3).map((r) => r.char)];
    return {
      ...base,
      type,
      prompt: { sentence, blankIndex },
      answer: { char: charRow.char },
      options: shuffle(options),
    };
  }

  // homophone
  const homophones = db
    .prepare(
      `SELECT * FROM chars WHERE pinyin = ? AND id != ? AND grade <= ? ORDER BY RANDOM() LIMIT 3`,
    )
    .all(charRow.pinyin, charRow.id, charRow.grade) as CharRow[];
  if (homophones.length === 0) {
    return generateExercise(db, { ...opts, type: 'pinyin-to-char' });
  }
  const options = [charRow.char, ...homophones.map((h) => h.char)];
  return {
    ...base,
    type: 'homophone',
    prompt: { pinyin: charRow.pinyin, sentence: `读音 [${charRow.pinyin}]，下列哪个是「${charRow.char}」？` },
    answer: { char: charRow.char },
    options: shuffle(options),
  };
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const ai = a[i] as T;
    const aj = a[j] as T;
    a[i] = aj;
    a[j] = ai;
  }
  return a;
}
