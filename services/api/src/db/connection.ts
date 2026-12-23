import Database from 'better-sqlite3';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { seedKnowledgePoints } from '../learning/knowledge-points.js';
import { seedEnglishWords } from './english-words.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export type DB = Database.Database;

export function openDatabase(path = config.DATABASE_PATH): DB {
  const resolved = resolve(path);
  if (resolved !== ':memory:') {
    mkdirSync(dirname(resolved), { recursive: true });
  }
  const db = new Database(resolved);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  applySchema(db);
  return db;
}

export function openInMemory(): DB {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  applySchema(db);
  return db;
}

export function applySchema(db: DB): void {
  const sql = readFileSync(resolve(__dirname, 'schema.sql'), 'utf8');
  db.exec(sql);
  // Reference data that assessment rows point at; loading it here means an
  // existing db gets it on startup without a reset or a manual seed step.
  seedKnowledgePoints(db);
  seedEnglishWords(db);
}
