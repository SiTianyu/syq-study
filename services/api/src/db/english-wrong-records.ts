import { nanoid } from 'nanoid';
import type { DB } from './connection.js';
import { REVIEW_INTERVALS_MS } from './wrong-records.js';

const OPEN_RECORD_SQL = `SELECT id, miss_count FROM wrong_records
  WHERE student_id = ? AND subject = 'english' AND source = 'practice'
    AND prompt = ? AND resolved_at IS NULL`;

export interface EnglishMissInput {
  studentId: string;
  word: string;
  meaning: string;
  givenMeaning: string;
}

export function recordEnglishMiss(db: DB, input: EnglishMissInput): void {
  const nextReview = new Date(Date.now() + REVIEW_INTERVALS_MS[0]!).toISOString();
  const title = `单词消消乐：${input.word}`;
  const existing = db.prepare(OPEN_RECORD_SQL).get(input.studentId, input.word) as
    | { id: string; miss_count: number }
    | undefined;

  if (existing) {
    db.prepare(
      `UPDATE wrong_records
       SET miss_count = miss_count + 1, last_missed_at = datetime('now'),
           next_review_at = ?, given_answer = ?, expected_answer = ?
       WHERE id = ?`,
    ).run(nextReview, input.givenMeaning, input.meaning, existing.id);
    return;
  }

  db.prepare(
    `INSERT INTO wrong_records
     (id, student_id, source, subject, question_type, title, prompt, given_answer, expected_answer, next_review_at)
     VALUES (?, ?, 'practice', 'english', 'word-match', ?, ?, ?, ?, ?)`,
  ).run(nanoid(12), input.studentId, title, input.word, input.givenMeaning, input.meaning, nextReview);
}

export function recordEnglishCorrect(db: DB, studentId: string, word: string): void {
  const open = db.prepare(OPEN_RECORD_SQL).get(studentId, word) as
    | { id: string; miss_count: number }
    | undefined;
  if (!open) return;

  if (open.miss_count <= 1) {
    db.prepare(
      `UPDATE wrong_records SET resolved_at = datetime('now'), last_reviewed_at = datetime('now') WHERE id = ?`,
    ).run(open.id);
    return;
  }
  const stage = Math.min(open.miss_count, REVIEW_INTERVALS_MS.length - 1);
  const next = new Date(Date.now() + REVIEW_INTERVALS_MS[stage]!).toISOString();
  db.prepare(
    `UPDATE wrong_records
     SET last_reviewed_at = datetime('now'), miss_count = miss_count - 1, next_review_at = ?
     WHERE id = ?`,
  ).run(next, open.id);
}
