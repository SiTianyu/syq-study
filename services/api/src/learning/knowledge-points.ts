import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KnowledgePoint } from '@syq/shared';
import { openDatabase, type DB } from '../db/connection.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILE = resolve(__dirname, '../seed/knowledge-points.json');

/**
 * Idempotent upsert: safe on every startup and on a live NAS db, and edits to
 * the JSON (names, ordering) propagate without a reset. Parents must precede
 * children in the file.
 */
export function seedKnowledgePoints(db: DB): number {
  const points = JSON.parse(readFileSync(FILE, 'utf8')) as KnowledgePoint[];
  const upsert = db.prepare(
    `INSERT INTO knowledge_points (id, subject, grade, term, name, parent_id, description, sort_index)
     VALUES (@id, @subject, @grade, @term, @name, @parentId, @description, @sortIndex)
     ON CONFLICT(id) DO UPDATE SET
       subject = excluded.subject, grade = excluded.grade, term = excluded.term,
       name = excluded.name, parent_id = excluded.parent_id,
       description = excluded.description, sort_index = excluded.sort_index`,
  );
  db.transaction(() => {
    for (const p of points) upsert.run(p);
  })();
  return points.length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDatabase();
  console.log(`upserted ${seedKnowledgePoints(db)} knowledge points`);
  db.close();
}
