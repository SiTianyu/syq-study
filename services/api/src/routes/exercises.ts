import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { generateExercise } from '../exercises/generate.js';

const NextQuery = z.object({
  studentId: z.string(),
  type: z
    .enum(['pinyin-to-char', 'word-formation', 'fill-blank', 'homophone'])
    .optional(),
});

interface StudentRow {
  id: string;
  grade: number;
  term: 'first' | 'second';
}

interface WrongRow {
  char_id: string;
}

const REVIEW_WEIGHT = 0.3;

export async function registerExerciseRoutes(app: FastifyInstance): Promise<void> {
  app.get('/next', async (req, reply) => {
    const q = NextQuery.parse(req.query);
    const student = app.db
      .prepare('SELECT id, grade, term FROM students WHERE id = ?')
      .get(q.studentId) as StudentRow | undefined;
    if (!student) return reply.notFound('student not found');

    const useReview = Math.random() < REVIEW_WEIGHT;
    let charId: string | undefined;
    if (useReview) {
      const due = app.db
        .prepare(
          `SELECT char_id FROM wrong_records
           WHERE student_id = ? AND char_id IS NOT NULL AND resolved_at IS NULL
             AND next_review_at <= datetime('now')
           ORDER BY next_review_at ASC LIMIT 1`,
        )
        .get(q.studentId) as WrongRow | undefined;
      if (due) charId = due.char_id;
    }

    const exercise = generateExercise(app.db, {
      grade: student.grade,
      term: student.term,
      ...(q.type ? { type: q.type } : {}),
      ...(charId ? { charId } : {}),
    });

    if (!exercise) return reply.notFound('no exercise available — seed data missing?');
    return exercise;
  });
}
