import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { recordPracticeCorrect, recordPracticeMiss } from '../db/wrong-records.js';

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
        recordPracticeMiss(app.db, {
          studentId: input.studentId,
          charId: input.charId,
          attemptId: id,
          questionType: input.exerciseType,
          prompt: input.expectedAnswer,
          givenAnswer: input.givenAnswer,
          expectedAnswer: input.expectedAnswer,
        });
      } else {
        recordPracticeCorrect(app.db, input.studentId, input.charId);
      }
    });
    insert();

    return reply.code(201).send({ id });
  });
}
