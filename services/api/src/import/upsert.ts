import { nanoid } from 'nanoid';
import type { ImportCharEntry, ImportConfirmResult, ImportPreview } from '@syq/shared';
import type { DB } from '../db/connection.js';
import { normalizePinyin, pinyinEqual } from './pinyin.js';

export interface UpsertContext {
  grade: number;
  term: 'first' | 'second';
  unit: number;
}

function deriveWordPinyin(_word: string, _char: string, _charPinyin: string): string {
  // Word-level pinyin is multi-syllable and not derivable from a single char's pinyin.
  // Return '' as a "not yet derived" marker (matches seed.ts convention). Proper derivation
  // (LLM extension or pinyin lib) is a phase 2.5 follow-up — see review B3.
  return '';
}

interface CharRow {
  id: string;
  char: string;
  pinyin: string;
}

/** Compute dry-run summary for preview UI. */
export function buildImportPreview(
  db: DB,
  ctx: UpsertContext,
  entries: ImportCharEntry[],
): ImportPreview {
  const findChar = db.prepare(
    `SELECT id, char, pinyin FROM chars WHERE char = ? AND grade = ? AND term = ?`,
  );
  const findWord = db.prepare(
    `SELECT id FROM words WHERE text = ? AND grade = ? AND term = ?`,
  );

  let newChars = 0;
  let updatedChars = 0;
  let newWords = 0;
  let skippedWords = 0;

  for (const e of entries) {
    const existing = findChar.get(e.char, ctx.grade, ctx.term) as CharRow | undefined;
    const normPinyin = normalizePinyin(e.pinyin);
    if (!existing) {
      newChars++;
    } else if (!pinyinEqual(existing.pinyin, normPinyin)) {
      updatedChars++;
    }

    const unit = e.unit ?? ctx.unit;
    for (const w of e.words) {
      const wordExisting = findWord.get(w, ctx.grade, ctx.term);
      if (wordExisting) skippedWords++;
      else newWords++;
    }
    void unit;
  }

  return {
    grade: ctx.grade,
    term: ctx.term,
    unit: ctx.unit,
    entries,
    summary: { newChars, updatedChars, newWords, skippedWords },
  };
}

/** Write confirmed entries to SQLite (upsert chars, insert new words). */
export function confirmImport(
  db: DB,
  ctx: UpsertContext,
  entries: ImportCharEntry[],
): ImportConfirmResult {
  const upsertChar = db.prepare(`
    INSERT INTO chars (id, char, pinyin, grade, term, unit, strokes, radical)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (char, grade, term) DO UPDATE SET
      pinyin = excluded.pinyin,
      unit = excluded.unit,
      strokes = COALESCE(excluded.strokes, chars.strokes),
      radical = COALESCE(excluded.radical, chars.radical)
  `);
  const findChar = db.prepare(
    `SELECT id FROM chars WHERE char = ? AND grade = ? AND term = ?`,
  );
  const findWord = db.prepare(
    `SELECT id FROM words WHERE text = ? AND grade = ? AND term = ?`,
  );
  const insertWord = db.prepare(
    `INSERT INTO words (id, text, pinyin, grade, term, unit) VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const insertWordChar = db.prepare(
    `INSERT OR IGNORE INTO word_chars (word_id, char_id, position) VALUES (?, ?, ?)`,
  );

  let charsInserted = 0;
  let charsUpdated = 0;
  let wordsInserted = 0;
  let wordsSkipped = 0;

  const tx = db.transaction(() => {
    for (const e of entries) {
      if (e.char.length !== 1) continue;
      const unit = e.unit ?? ctx.unit;
      const normPinyin = normalizePinyin(e.pinyin);
      const existed = findChar.get(e.char, ctx.grade, ctx.term) as { id: string } | undefined;
      const charId = existed?.id ?? nanoid(12);

      const r = upsertChar.run(
        charId,
        e.char,
        normPinyin,
        ctx.grade,
        ctx.term,
        unit,
        e.strokes ?? null,
        e.radical ?? null,
      );
      if (existed) {
        if (r.changes > 0) charsUpdated++;
      } else {
        charsInserted++;
      }

      const finalCharId = (findChar.get(e.char, ctx.grade, ctx.term) as { id: string }).id;

      for (const w of e.words) {
        const wordExisting = findWord.get(w, ctx.grade, ctx.term) as { id: string } | undefined;
        let wordId = wordExisting?.id;
        if (!wordId) {
          wordId = nanoid(12);
          insertWord.run(
            wordId,
            w,
            deriveWordPinyin(w, e.char, normPinyin),
            ctx.grade,
            ctx.term,
            unit,
          );
          wordsInserted++;
        } else {
          wordsSkipped++;
        }
        const pos = [...w].indexOf(e.char);
        if (pos >= 0) insertWordChar.run(wordId, finalCharId, pos);
      }
    }
  });

  tx();
  return { charsInserted, charsUpdated, wordsInserted, wordsSkipped };
}
