import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { WrongRecord } from '@syq/shared';

const Query = z.object({
  studentId: z.string(),
  includeResolved: z.coerce.boolean().optional().default(false),
});

interface WrongRow {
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
  attempt_id: string | null;
  miss_count: number;
  last_missed_at: string;
  last_reviewed_at: string | null;
  resolved_at: string | null;
  next_review_at: string;
}

const toWrongRecord = (r: WrongRow): WrongRecord => ({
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
  attemptId: r.attempt_id,
  missCount: r.miss_count,
  lastMissedAt: r.last_missed_at,
  lastReviewedAt: r.last_reviewed_at,
  resolvedAt: r.resolved_at,
  nextReviewAt: r.next_review_at,
});

export async function registerWrongRecordRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (req) => {
    const q = Query.parse(req.query);
    const rows = app.db
      .prepare(
        `SELECT * FROM wrong_records WHERE student_id = ? ${
          q.includeResolved ? '' : 'AND resolved_at IS NULL'
        } ORDER BY last_missed_at DESC`,
      )
      .all(q.studentId) as WrongRow[];
    return rows.map(toWrongRecord);
  });
}
