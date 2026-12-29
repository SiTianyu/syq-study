import { nanoid } from 'nanoid';
import type { DrillAnswer, DrillQuestion, DrillRoundMode, DrillRoundQuestion, DrillRoundResult } from '@syq/shared';
import type { LevelledFact } from '../math/drill/compose-round.js';
import { classifyError } from '../math/drill/error-type.js';
import type { AnswerSample, PlayedRound } from '../math/drill/progress.js';
import { questionTitle } from '../questions/metadata.js';
import type { DB } from './connection.js';
import { REVIEW_INTERVALS_MS } from './wrong-records.js';

const HISTORY_LIMIT = 300;

export interface DrillRoundRow {
  id: string;
  studentId: string;
  levelId: string;
  countsForUnlock: boolean;
  questions: DrillRoundQuestion[];
  result: DrillRoundResult | null;
}

export function insertRound(
  db: DB,
  round: {
    studentId: string;
    levelId: string;
    mode: DrillRoundMode;
    countsForUnlock: boolean;
    questions: DrillRoundQuestion[];
  },
): string {
  const id = nanoid(12);
  db.prepare(
    `INSERT INTO math_drill_rounds (id, student_id, level_id, mode, counts_for_unlock, questions)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    round.studentId,
    round.levelId,
    round.mode,
    round.countsForUnlock ? 1 : 0,
    JSON.stringify(round.questions),
  );
  return id;
}

export function loadRound(db: DB, id: string): DrillRoundRow | null {
  const row = db
    .prepare('SELECT student_id, level_id, counts_for_unlock, questions, result FROM math_drill_rounds WHERE id = ?')
    .get(id) as
      | { student_id: string; level_id: string; counts_for_unlock: number; questions: string; result: string | null }
      | undefined;
  if (!row) return null;
  return {
    id,
    studentId: row.student_id,
    levelId: row.level_id,
    countsForUnlock: row.counts_for_unlock === 1,
    questions: JSON.parse(row.questions) as DrillRoundQuestion[],
    result: row.result ? (JSON.parse(row.result) as DrillRoundResult) : null,
  };
}

export function finishRound(db: DB, id: string, result: DrillRoundResult): void {
  db.prepare(
    `UPDATE math_drill_rounds
     SET result = ?, submitted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
  ).run(JSON.stringify(result), id);
}

export function resetProgress(db: DB, studentId: string): void {
  db.prepare(
    `INSERT OR IGNORE INTO math_drill_retired_rounds (round_id)
     SELECT id FROM math_drill_rounds WHERE student_id = ?`,
  ).run(studentId);
}

export function playedRounds(db: DB, studentId: string): PlayedRound[] {
  const rows = db
    .prepare(
      `SELECT r.level_id AS levelId, r.counts_for_unlock AS counts,
         SUM(a.correct = 1 AND a.hint_used = 0) AS independent
       FROM math_drill_rounds r JOIN math_drill_answers a ON a.round_id = r.id
       WHERE r.student_id = ? AND r.id NOT IN (SELECT round_id FROM math_drill_retired_rounds)
       GROUP BY r.id ORDER BY r.submitted_at IS NULL, r.submitted_at, r.rowid`,
    )
    .all(studentId) as Array<{ levelId: string; counts: number; independent: number }>;
  return rows.map((r) => ({ levelId: r.levelId, countsForUnlock: r.counts === 1, independent: r.independent }));
}

export interface AnswerHistory extends AnswerSample, LevelledFact {}

/** Newest first, since the latest reset. */
export function answerHistory(db: DB, studentId: string): AnswerHistory[] {
  const rows = db
    .prepare(
      `SELECT skill, form, level_id AS levelId, fact_key AS factKey,
         (correct = 1 AND hint_used = 0) AS independent, duration_ms AS durationMs
       FROM math_drill_answers
       WHERE student_id = ? AND round_id NOT IN (SELECT round_id FROM math_drill_retired_rounds)
       ORDER BY answered_at DESC, rowid DESC LIMIT ?`,
    )
    .all(studentId, HISTORY_LIMIT) as Array<Omit<AnswerHistory, 'independent'> & { independent: number }>;
  return rows.map((r) => ({ ...r, independent: r.independent === 1 }));
}

export interface PendingReview extends LevelledFact {
  isDue: boolean;
}

/** Most overdue first. */
export function pendingReviews(db: DB, studentId: string, now: Date): PendingReview[] {
  const rows = db
    .prepare(
      `SELECT skill, form, level_id AS levelId, fact_key AS factKey, next_review_at AS nextReviewAt
       FROM math_drill_reviews WHERE student_id = ? ORDER BY next_review_at, fact_key`,
    )
    .all(studentId) as Array<LevelledFact & { nextReviewAt: string }>;
  return rows.map(({ nextReviewAt, ...fact }) => ({ ...fact, isDue: nextReviewAt <= now.toISOString() }));
}

const nextReviewAt = (now: Date, stage: number): string =>
  new Date(now.getTime() + REVIEW_INTERVALS_MS[stage]!).toISOString();

/** One open wrong_records row per unresolved fact; repeats only raise its count. */
function recordMiss(db: DB, studentId: string, q: DrillQuestion, given: number | null, now: Date): string {
  const givenText = given === null ? '' : String(given);
  const expected = String(q.answer);
  const review = nextReviewAt(now, 0);

  db.prepare(
    `INSERT INTO math_drill_reviews (student_id, fact_key, skill, form, level_id, stage, next_review_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)
     ON CONFLICT (student_id, fact_key) DO UPDATE SET
       skill = excluded.skill, form = excluded.form, level_id = excluded.level_id,
       stage = 0, next_review_at = excluded.next_review_at`,
  ).run(studentId, q.factKey, q.skill, q.form, q.levelId, review);

  const open = db
    .prepare(
      `SELECT w.id FROM wrong_records w JOIN math_drill_answers a ON a.wrong_record_id = w.id
       WHERE a.student_id = ? AND a.fact_key = ? AND w.resolved_at IS NULL LIMIT 1`,
    )
    .get(studentId, q.factKey) as { id: string } | undefined;
  if (open) {
    db.prepare(
      `UPDATE wrong_records
       SET miss_count = miss_count + 1, last_missed_at = datetime('now'), next_review_at = ?,
           title = ?, prompt = ?, given_answer = ?, expected_answer = ?
       WHERE id = ?`,
    ).run(review, questionTitle('drill', q.prompt), q.prompt, givenText, expected, open.id);
    return open.id;
  }

  const id = nanoid(12);
  db.prepare(
    `INSERT INTO wrong_records
     (id, student_id, source, subject, question_type, title, prompt, given_answer, expected_answer, next_review_at)
     VALUES (?, ?, 'practice', 'math', 'drill', ?, ?, ?, ?, ?)`,
  ).run(id, studentId, questionTitle('drill', q.prompt), q.prompt, givenText, expected, review);
  return id;
}

/** Only an answer to a due review moves it on, so repeats within one sitting don't clear a fact. */
function recordIndependentCorrect(db: DB, studentId: string, factKey: string, now: Date): void {
  const review = db
    .prepare('SELECT stage, next_review_at FROM math_drill_reviews WHERE student_id = ? AND fact_key = ?')
    .get(studentId, factKey) as { stage: number; next_review_at: string } | undefined;
  if (!review || review.next_review_at > now.toISOString()) return;

  const openRecords = `SELECT wrong_record_id FROM math_drill_answers
    WHERE student_id = ? AND fact_key = ? AND wrong_record_id IS NOT NULL`;
  const stage = review.stage + 1;
  if (stage >= REVIEW_INTERVALS_MS.length) {
    db.prepare('DELETE FROM math_drill_reviews WHERE student_id = ? AND fact_key = ?').run(studentId, factKey);
    db.prepare(
      `UPDATE wrong_records SET resolved_at = datetime('now'), last_reviewed_at = datetime('now')
       WHERE resolved_at IS NULL AND id IN (${openRecords})`,
    ).run(studentId, factKey);
    return;
  }
  const next = nextReviewAt(now, stage);
  db.prepare(
    'UPDATE math_drill_reviews SET stage = ?, next_review_at = ? WHERE student_id = ? AND fact_key = ?',
  ).run(stage, next, studentId, factKey);
  db.prepare(
    `UPDATE wrong_records SET last_reviewed_at = datetime('now'), next_review_at = ?
     WHERE resolved_at IS NULL AND id IN (${openRecords})`,
  ).run(next, studentId, factKey);
}

export function recordAnswer(
  db: DB,
  round: { id: string; studentId: string },
  seq: number,
  question: DrillQuestion,
  answer: DrillAnswer,
  now: Date,
): void {
  const correct = answer.given === question.answer;
  const wrongRecordId = correct ? null : recordMiss(db, round.studentId, question, answer.given, now);
  if (correct && !answer.hintUsed) recordIndependentCorrect(db, round.studentId, question.factKey, now);

  db.prepare(
    `INSERT INTO math_drill_answers
     (id, round_id, student_id, seq, skill, form, level_id, fact_key, prompt, expected, given,
      correct, hint_used, duration_ms, error_type, wrong_record_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    nanoid(12),
    round.id,
    round.studentId,
    seq,
    question.skill,
    question.form,
    question.levelId,
    question.factKey,
    question.prompt,
    question.answer,
    answer.given,
    correct ? 1 : 0,
    answer.hintUsed ? 1 : 0,
    answer.durationMs,
    correct ? null : classifyError(question, answer.given),
    wrongRecordId,
  );
}
