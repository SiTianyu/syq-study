import { resolve } from 'node:path';
import { config } from '../config.js';
import { openDatabase, type DB } from './connection.js';

const FIXED_NAME = '司越齐';

interface StudentSummary {
  id: string;
  name: string;
  created_at: string;
  attempts: number;
  wrong_records: number;
}

export function listStudents(db: DB): StudentSummary[] {
  return db
    .prepare(
      `SELECT s.id, s.name, s.created_at,
         (SELECT COUNT(*) FROM attempts a WHERE a.student_id = s.id) AS attempts,
         (SELECT COUNT(*) FROM wrong_records w WHERE w.student_id = s.id) AS wrong_records
       FROM students s ORDER BY s.created_at, s.rowid`,
    )
    .all() as StudentSummary[];
}

/**
 * Keep the earliest student, delete the rest (their rows go via ON DELETE
 * CASCADE), and make sure the survivor is named so `/api/students/current`
 * finds it. Destructive: other students' data is gone.
 */
export function dedupeStudents(db: DB): { kept: string; deleted: string[] } {
  const [keep, ...rest] = listStudents(db);
  if (!keep) return { kept: '', deleted: [] };
  const run = db.transaction(() => {
    for (const s of rest) db.prepare('DELETE FROM students WHERE id = ?').run(s.id);
    if (keep.name !== FIXED_NAME) {
      db.prepare(`UPDATE students SET name = ?, updated_at = datetime('now') WHERE id = ?`).run(FIXED_NAME, keep.id);
    }
  });
  run();
  return { kept: keep.id, deleted: rest.map((s) => s.id) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDatabase();
  console.log(`db: ${resolve(config.DATABASE_PATH)}`);
  console.table(listStudents(db));
  if (process.argv.includes('--yes')) {
    const { kept, deleted } = dedupeStudents(db);
    console.log(`kept ${kept}, deleted ${deleted.length}: ${deleted.join(', ') || '-'}`);
  } else {
    console.log('dry run — the earliest row is kept; pass --yes to delete the others');
  }
  db.close();
}
