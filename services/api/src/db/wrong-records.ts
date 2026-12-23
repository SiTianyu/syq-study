import { nanoid } from 'nanoid';
import type { Subject, WrongRecord } from '@syq/shared';
import type { DB } from './connection.js';

export interface WrongRow {
  id: string;
  student_id: string;
  source: string;
  subject: string;
  question_type: string;
  title: string;
  prompt: string;
  given_answer: string;
  expected_answer: string;
  char_id: string | null;
  homework_item_id: string | null;
  image_id: string | null;
  attempt_id: string | null;
  miss_count: number;
  last_missed_at: string;
  last_reviewed_at: string | null;
  resolved_at: string | null;
  next_review_at: string;
}

export function toWrongRecord(r: WrongRow): WrongRecord {
  return {
    id: r.id,
    studentId: r.student_id,
    source: r.source as WrongRecord['source'],
    subject: r.subject as WrongRecord['subject'],
    questionType: r.question_type,
    title: r.title,
    prompt: r.prompt,
    givenAnswer: r.given_answer,
    expectedAnswer: r.expected_answer,
    charId: r.char_id,
    homeworkItemId: r.homework_item_id,
    imageId: r.image_id,
    attemptId: r.attempt_id,
    missCount: r.miss_count,
    lastMissedAt: r.last_missed_at,
    lastReviewedAt: r.last_reviewed_at,
    resolvedAt: r.resolved_at,
    nextReviewAt: r.next_review_at,
  };
}

export const REVIEW_INTERVALS_MS = [
  10 * 60 * 1000,
  24 * 60 * 60 * 1000,
  3 * 24 * 60 * 60 * 1000,
  7 * 24 * 60 * 60 * 1000,
];

/** A wrong record the diagnosis/LLM pipeline can handle; English rows have no knowledge points. */
export type DiagnosableWrongRecord = WrongRecord & { subject: Subject };

export function toDiagnosableRecord(r: WrongRow): DiagnosableWrongRecord | null {
  const rec = toWrongRecord(r);
  return rec.subject === 'english' ? null : { ...rec, subject: rec.subject };
}

const EXERCISE_TYPE_LABEL: Record<string, string> = {
  'pinyin-to-char': '拼音识字',
  'word-formation': '组词',
  'fill-blank': '填空',
  homophone: '同音字',
};

export interface PracticeMissInput {
  studentId: string;
  charId: string;
  attemptId: string;
  questionType: string;
  prompt: string;
  givenAnswer: string;
  expectedAnswer: string;
}

function practiceTitle(charGlyph: string | null, questionType: string): string {
  const label = EXERCISE_TYPE_LABEL[questionType] ?? questionType;
  return charGlyph ? `${label}：${charGlyph}` : label;
}

/** Returns the id of the created or updated wrong_records row. */
export function recordPracticeMiss(db: DB, input: PracticeMissInput): string {
  const charRow = db
    .prepare('SELECT char FROM chars WHERE id = ?')
    .get(input.charId) as { char: string } | undefined;
  const title = practiceTitle(charRow?.char ?? null, input.questionType);
  const nextReview = new Date(Date.now() + REVIEW_INTERVALS_MS[0]!).toISOString();

  const existing = db
    .prepare(
      `SELECT id, miss_count FROM wrong_records
       WHERE student_id = ? AND char_id = ? AND source = 'practice' AND resolved_at IS NULL`,
    )
    .get(input.studentId, input.charId) as { id: string; miss_count: number } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE wrong_records
       SET miss_count = miss_count + 1,
           last_missed_at = datetime('now'),
           next_review_at = ?,
           attempt_id = ?,
           question_type = ?,
           title = ?,
           prompt = ?,
           given_answer = ?,
           expected_answer = ?
       WHERE id = ?`,
    ).run(
      nextReview,
      input.attemptId,
      input.questionType,
      title,
      input.prompt,
      input.givenAnswer,
      input.expectedAnswer,
      existing.id,
    );
    return existing.id;
  }

  const id = nanoid(12);
  db.prepare(
    `INSERT INTO wrong_records
     (id, student_id, source, subject, question_type, title, prompt, given_answer, expected_answer,
      char_id, attempt_id, next_review_at)
     VALUES (?, ?, 'practice', 'chinese', ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.studentId,
    input.questionType,
    title,
    input.prompt,
    input.givenAnswer,
    input.expectedAnswer,
    input.charId,
    input.attemptId,
    nextReview,
  );
  return id;
}

export function recordPracticeCorrect(db: DB, studentId: string, charId: string): void {
  const wa = db
    .prepare(
      `SELECT id, miss_count FROM wrong_records
       WHERE student_id = ? AND char_id = ? AND source = 'practice' AND resolved_at IS NULL`,
    )
    .get(studentId, charId) as { id: string; miss_count: number } | undefined;

  if (!wa) return;

  const stage = Math.min(wa.miss_count, REVIEW_INTERVALS_MS.length - 1);
  const intervalMs = REVIEW_INTERVALS_MS[stage]!;
  const next = new Date(Date.now() + intervalMs).toISOString();

  if (wa.miss_count <= 1) {
    db.prepare(
      `UPDATE wrong_records SET resolved_at = datetime('now'), last_reviewed_at = datetime('now') WHERE id = ?`,
    ).run(wa.id);
  } else {
    db.prepare(
      `UPDATE wrong_records
       SET last_reviewed_at = datetime('now'), miss_count = miss_count - 1, next_review_at = ?
       WHERE id = ?`,
    ).run(next, wa.id);
  }
}
