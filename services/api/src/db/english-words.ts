import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EnglishWord } from '@syq/shared';
import type { DB } from './connection.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILE = resolve(__dirname, '../seed/english-words.json');

/** INSERT OR IGNORE so words the parent added or edited are never overwritten on restart. */
export function seedEnglishWords(db: DB): void {
  const words = JSON.parse(readFileSync(FILE, 'utf8')) as EnglishWord[];
  const insert = db.prepare(
    'INSERT OR IGNORE INTO english_words (id, word, meaning) VALUES (@id, @word, @meaning)',
  );
  db.transaction(() => {
    for (const w of words) insert.run(w);
  })();
}
