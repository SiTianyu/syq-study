import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { WrongAnswer } from '@syq/shared';

const Query = z.object({
  studentId: z.string(),
  includeResolved: z.coerce.boolean().optional().default(false),
});

interface WrongRow {
  id: string;
  student_id: string;
  char_id: string;
  miss_count: number;
  last_missed_at: string;
  last_reviewed_at: string | null;
  resolved_at: string | null;
  next_review_at: string;
}

const toWrongAnswer = (r: WrongRow): WrongAnswer => ({
  id: r.id,
  studentId: r.student_id,
  charId: r.char_id,
  missCount: r.miss_count,
  lastMissedAt: r.last_missed_at,
  lastReviewedAt: r.last_reviewed_at,
  resolvedAt: r.resolved_at,
  nextReviewAt: r.next_review_at,
});

export async function registerWrongAnswerRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (req) => {
    const q = Query.parse(req.query);
    const rows = app.db
      .prepare(
        `SELECT * FROM wrong_answers WHERE student_id = ? ${
          q.includeResolved ? '' : 'AND resolved_at IS NULL'
        } ORDER BY last_missed_at DESC`,
      )
      .all(q.studentId) as WrongRow[];
    return rows.map(toWrongAnswer);
  });
}
