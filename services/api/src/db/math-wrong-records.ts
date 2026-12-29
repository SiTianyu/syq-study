import { nanoid } from 'nanoid';
import { questionTitle } from '../questions/metadata.js';
import type { DB } from './connection.js';
import { REVIEW_INTERVALS_MS } from './wrong-records.js';

export interface MathThinkingMissInput {
  studentId: string;
  prompt: string;
  givenAnswer: string;
  expectedAnswer: string;
}

/** A worksheet question the child missed. Returns the new wrong_records id. */
export function recordMathThinkingMiss(db: DB, input: MathThinkingMissInput): string {
  const id = nanoid(12);
  const nextReview = new Date(Date.now() + REVIEW_INTERVALS_MS[0]!).toISOString();
  db.prepare(
    `INSERT INTO wrong_records
     (id, student_id, source, subject, question_type, title, prompt, given_answer, expected_answer, next_review_at)
     VALUES (?, ?, 'practice', 'math', 'thinking', ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.studentId,
    questionTitle('thinking', input.prompt),
    input.prompt,
    input.givenAnswer,
    input.expectedAnswer,
    nextReview,
  );
  return id;
}
