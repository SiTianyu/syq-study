import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';

const AttemptInput = z.object({
  studentId: z.string(),
  exerciseId: z.string(),
  exerciseType: z.enum(['pinyin-to-char', 'word-formation', 'fill-blank', 'homophone']),
  charId: z.string(),
  correct: z.boolean(),
  givenAnswer: z.string(),
  expectedAnswer: z.string(),
  durationMs: z.number().int().min(0),
});

const REVIEW_INTERVALS_MS = [
  10 * 60 * 1000,         // 10 min
  24 * 60 * 60 * 1000,    // 1 day
  3 * 24 * 60 * 60 * 1000, // 3 days
  7 * 24 * 60 * 60 * 1000, // 7 days
];

export async function registerAttemptRoutes(app: FastifyInstance): Promise<void> {
  app.post('/', async (req, reply) => {
    const input = AttemptInput.parse(req.body);
    const id = nanoid(12);

    const insert = app.db.transaction(() => {
      app.db
        .prepare(
          `INSERT INTO attempts
           (id, student_id, exercise_id, exercise_type, char_id, correct, given_answer, expected_answer, duration_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.studentId,
          input.exerciseId,
          input.exerciseType,
          input.charId,
          input.correct ? 1 : 0,
          input.givenAnswer,
          input.expectedAnswer,
          input.durationMs,
        );

      if (!input.correct) {
        const existing = app.db
          .prepare(
            'SELECT miss_count FROM wrong_answers WHERE student_id = ? AND char_id = ? AND resolved_at IS NULL',
          )
          .get(input.studentId, input.charId) as { miss_count: number } | undefined;
        const nextReview = new Date(Date.now() + REVIEW_INTERVALS_MS[0]!).toISOString();
        if (existing) {
          app.db
            .prepare(
              `UPDATE wrong_answers
               SET miss_count = miss_count + 1, last_missed_at = datetime('now'), next_review_at = ?
               WHERE student_id = ? AND char_id = ? AND resolved_at IS NULL`,
            )
            .run(nextReview, input.studentId, input.charId);
        } else {
          app.db
            .prepare(
              `INSERT INTO wrong_answers (id, student_id, char_id, next_review_at) VALUES (?, ?, ?, ?)`,
            )
            .run(nanoid(12), input.studentId, input.charId, nextReview);
        }
      } else {
        const wa = app.db
          .prepare(
            'SELECT id, miss_count FROM wrong_answers WHERE student_id = ? AND char_id = ? AND resolved_at IS NULL',
          )
          .get(input.studentId, input.charId) as
          | { id: string; miss_count: number }
          | undefined;
        if (wa) {
          const stage = Math.min(wa.miss_count, REVIEW_INTERVALS_MS.length - 1);
          const intervalMs = REVIEW_INTERVALS_MS[stage]!;
          const next = new Date(Date.now() + intervalMs).toISOString();
          if (wa.miss_count <= 1) {
            app.db
              .prepare(
                `UPDATE wrong_answers SET resolved_at = datetime('now'), last_reviewed_at = datetime('now') WHERE id = ?`,
              )
              .run(wa.id);
          } else {
            app.db
              .prepare(
                `UPDATE wrong_answers SET last_reviewed_at = datetime('now'), miss_count = miss_count - 1, next_review_at = ? WHERE id = ?`,
              )
              .run(next, wa.id);
          }
        }
      }
    });
    insert();

    return reply.code(201).send({ id });
  });
}
