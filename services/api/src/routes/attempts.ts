import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { appendAssessment } from '../db/assessments.js';
import { recordPracticeCorrect, recordPracticeMiss } from '../db/wrong-records.js';
import { mapToKnowledgePoint } from '../questions/knowledge-point-mapping.js';

const AttemptInput = z.object({
  studentId: z.string(),
  exerciseId: z.string(),
  exerciseType: z.enum(['pinyin-to-char', 'word-formation', 'fill-blank', 'homophone']),
  charId: z.string(),
  correct: z.boolean(),
  givenAnswer: z.string(),
  expectedAnswer: z.string(),
  durationMs: z.number().int().min(0),
  hintCount: z.number().int().min(0).optional(),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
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

      let wrongRecordId: string | null = null;
      if (!input.correct) {
        wrongRecordId = recordPracticeMiss(app.db, {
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

      // Practice content is tied to the char's textbook grade, which may differ
      // from the student's current grade.
      const char = app.db
        .prepare('SELECT grade, term FROM chars WHERE id = ?')
        .get(input.charId) as { grade: number; term: 'first' | 'second' };
      appendAssessment(app.db, {
        studentId: input.studentId,
        knowledgePointId: mapToKnowledgePoint({
          subject: 'chinese',
          questionType: input.exerciseType,
          grade: char.grade,
          term: char.term,
        }),
        subject: 'chinese',
        source: 'practice',
        wrongRecordId,
        questionType: input.exerciseType,
        prompt: input.expectedAnswer,
        givenAnswer: input.givenAnswer,
        expectedAnswer: input.expectedAnswer,
        isCorrect: input.correct,
        independent: true,
        hintCount: input.hintCount ?? 0,
        difficulty: input.difficulty ?? 2,
        diagnosedBy: 'rule',
      });
    });
    insert();

    return reply.code(201).send({ id });
  });
}
