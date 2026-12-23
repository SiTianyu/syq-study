import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nanoid } from 'nanoid';
import { seedKnowledgePoints } from '../learning/knowledge-points.js';
import { openDatabase, type DB } from './connection.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(__dirname, '../seed');

interface SeedFile {
  grade: number;
  term: 'first' | 'second';
  units: Array<{
    unit: number;
    title: string;
    chars: Array<{
      char: string;
      pinyin: string;
      words: string[];
      strokes?: number;
      radical?: string;
    }>;
  }>;
}

export function seedDatabase(db: DB): { chars: number; words: number } {
  // These two have their own loaders and a different shape (no `units`).
  const NON_TEXTBOOK = new Set(['knowledge-points.json', 'english-words.json']);
  const files = readdirSync(SEED_DIR).filter((f) => f.endsWith('.json') && !NON_TEXTBOOK.has(f));

  let charCount = 0;
  let wordCount = 0;

  const insertChar = db.prepare(
    `INSERT OR IGNORE INTO chars (id, char, pinyin, grade, term, unit, strokes, radical) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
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

  const tx = db.transaction((seed: SeedFile) => {
    for (const u of seed.units) {
      for (const c of u.chars) {
        const charId = nanoid(12);
        const r = insertChar.run(
          charId,
          c.char,
          c.pinyin,
          seed.grade,
          seed.term,
          u.unit,
          c.strokes ?? null,
          c.radical ?? null,
        );
        if (r.changes > 0) charCount++;

        const finalCharId = (findChar.get(c.char, seed.grade, seed.term) as { id: string }).id;

        for (const w of c.words) {
          const existing = findWord.get(w, seed.grade, seed.term) as { id: string } | undefined;
          let wordId = existing?.id;
          if (!wordId) {
            wordId = nanoid(12);
            insertWord.run(wordId, w, derivePinyin(w, c.char, c.pinyin), seed.grade, seed.term, u.unit);
            wordCount++;
          }
          // Link the seed character to the word
          const pos = [...w].indexOf(c.char);
          if (pos >= 0) insertWordChar.run(wordId, finalCharId, pos);
        }
      }
    }
  });

  for (const file of files) {
    const path = resolve(SEED_DIR, file);
    const seed = JSON.parse(readFileSync(path, 'utf8')) as SeedFile;
    tx(seed);
  }

  seedKnowledgePoints(db);

  return { chars: charCount, words: wordCount };
}

function derivePinyin(_word: string, _char: string, _charPinyin: string): string {
  // Pinyin for full word is not in seed JSON yet — placeholder.
  // Phase 2 import flow will populate proper word pinyin.
  return '';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDatabase();
  const { chars, words } = seedDatabase(db);
  console.log(`seeded ${chars} chars, ${words} words`);
  db.close();
}
