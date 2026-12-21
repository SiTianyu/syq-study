import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { Bbox, HomeworkReview, HomeworkReviewItem, Subject } from '@syq/shared';
import { imageMimeErrorMessage, resolveImageMime } from '../http/image-mime.js';
import { fieldValue } from '../http/multipart-fields.js';
import { formatLlmClientError } from '../llm/errors.js';
import { gradeHomeworkCached } from '../llm/index.js';
import { appendAssessment } from '../db/assessments.js';
import { verifyEquation } from '../math/arithmetic.js';
import { reconcileMathItems } from '../math/reconcile.js';
import { mapToKnowledgePoint } from '../questions/knowledge-point-mapping.js';
import { parseSubject, questionTitle, resolveCharId } from '../questions/metadata.js';

interface ReviewRow {
  id: string;
  student_id: string;
  subject: string;
  grade: number;
  term: 'first' | 'second';
  status: string;
  image_sha256: string;
  created_at: string;
  confirmed_at: string | null;
}

interface ItemRow {
  id: string;
  review_id: string;
  sort_index: number;
  question_type: string;
  prompt: string;
  student_answer: string;
  expected_answer: string;
  is_correct: number;
  char_id: string | null;
  bbox: string | null;
}

function parseBbox(raw: string | null): Bbox | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Bbox;
  } catch {
    return null;
  }
}

function toItem(r: ItemRow): HomeworkReviewItem {
  return {
    id: r.id,
    reviewId: r.review_id,
    sortIndex: r.sort_index,
    questionType: r.question_type,
    prompt: r.prompt,
    studentAnswer: r.student_answer,
    expectedAnswer: r.expected_answer,
    isCorrect: r.is_correct === 1,
    charId: r.char_id,
    bbox: parseBbox(r.bbox),
  };
}

function loadReview(db: FastifyInstance['db'], id: string): HomeworkReview | null {
  const review = db.prepare('SELECT * FROM homework_reviews WHERE id = ?').get(id) as
    | ReviewRow
    | undefined;
  if (!review) return null;
  const items = db
    .prepare(
      'SELECT * FROM homework_review_items WHERE review_id = ? ORDER BY sort_index ASC',
    )
    .all(id) as ItemRow[];
  return {
    id: review.id,
    studentId: review.student_id,
    subject: review.subject as HomeworkReview['subject'],
    grade: review.grade,
    term: review.term,
    status: review.status as HomeworkReview['status'],
    imageSha256: review.image_sha256,
    createdAt: review.created_at,
    confirmedAt: review.confirmed_at,
    items: items.map(toItem),
  };
}

const PatchBody = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        questionType: z.string().optional(),
        prompt: z.string().optional(),
        studentAnswer: z.string().optional(),
        expectedAnswer: z.string().optional(),
        isCorrect: z.boolean().optional(),
        charId: z.string().nullable().optional(),
      }),
    )
    .min(1),
});

export async function registerHomeworkReviewRoutes(app: FastifyInstance): Promise<void> {
  app.post('/grade', async (req, reply) => {
    const data = await req.file();
    if (!data) {
      return reply.badRequest('missing image file field "image"');
    }

    const studentId = fieldValue(data.fields, 'studentId');
    if (!studentId) {
      return reply.badRequest('missing studentId');
    }
    const subject = parseSubject(fieldValue(data.fields, 'subject'));
    if (!subject) return reply.badRequest('invalid subject');

    const student = app.db
      .prepare('SELECT id, grade, term FROM students WHERE id = ?')
      .get(studentId) as { id: string; grade: number; term: 'first' | 'second' } | undefined;
    if (!student) return reply.notFound('student not found');

    const buf = await data.toBuffer();
    const resolved = resolveImageMime(data.mimetype, data.filename);
    if (!resolved.ok) {
      return reply.badRequest(imageMimeErrorMessage(resolved));
    }
    const mime = resolved.mime;

    const imageSha256 = createHash('sha256').update(buf).digest('hex');

    try {
      const { result, cacheHit } = await gradeHomeworkCached(
        {
          image: buf,
          mimeType: mime,
          grade: student.grade,
          term: student.term,
          subject,
        },
        app.log,
      );
      app.log.info({ cacheHit, subject, imageSha256: imageSha256.slice(0, 12) }, 'grade-homework');

      let items = result.items;
      if (subject === 'math') {
        const reconciled = reconcileMathItems(items);
        items = reconciled.items;
        for (const o of reconciled.overrides) {
          app.log.info(o, 'AI understands, program verifies: program verdict overrides LLM');
        }
        // Not persisted (no column, by design): the flag only reaches the log here.
        for (const [i, item] of items.entries()) {
          if (item.equation && verifyEquation(item.equation, item.expectedAnswer) === 'mismatch') {
            app.log.warn({ index: i, equation: item.equation, expectedAnswer: item.expectedAnswer }, 'equation disagrees with expected answer');
          }
        }
      }

      const reviewId = nanoid(12);
      const insert = app.db.transaction(() => {
        app.db
          .prepare(
            `INSERT INTO homework_reviews
             (id, student_id, subject, grade, term, status, image_sha256)
             VALUES (?, ?, ?, ?, ?, 'draft', ?)`,
          )
          .run(reviewId, studentId, subject, student.grade, student.term, imageSha256);

        const insItem = app.db.prepare(
          `INSERT INTO homework_review_items
           (id, review_id, sort_index, question_type, prompt, student_answer, expected_answer,
            is_correct, char_id, bbox)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );

        items.forEach((item, idx) => {
          const charId =
            subject === 'chinese'
              ? resolveCharId(app.db, item.relatedChar, student.grade, student.term)
              : null;
          insItem.run(
            nanoid(12),
            reviewId,
            idx,
            item.questionType,
            item.prompt,
            item.studentAnswer,
            item.expectedAnswer,
            item.isCorrect ? 1 : 0,
            charId,
            item.bbox ? JSON.stringify(item.bbox) : null,
          );
        });
      });
      insert();

      const review = loadReview(app.db, reviewId);
      return reply.code(201).send(review);
    } catch (err) {
      const message = formatLlmClientError(err, '作业批改');
      if (message.includes('LLM 未配置')) {
        return reply.code(503).send({
          statusCode: 503,
          error: 'Service Unavailable',
          message,
        });
      }
      app.log.error({ err }, 'grade-homework failed');
      return reply.code(502).send({
        statusCode: 502,
        error: 'Bad Gateway',
        message,
      });
    }
  });

  app.get('/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const review = loadReview(app.db, id);
    if (!review) return reply.notFound('review not found');
    return review;
  });

  app.patch('/:id/items', async (req, reply) => {
    const { id } = req.params as { id: string };
    const review = app.db
      .prepare('SELECT id, status FROM homework_reviews WHERE id = ?')
      .get(id) as { id: string; status: string } | undefined;
    if (!review) return reply.notFound('review not found');
    if (review.status !== 'draft') {
      return reply.badRequest('only draft reviews can be edited');
    }

    const body = PatchBody.parse(req.body);
    const update = app.db.prepare(
      `UPDATE homework_review_items SET
         question_type = COALESCE(?, question_type),
         prompt = COALESCE(?, prompt),
         student_answer = COALESCE(?, student_answer),
         expected_answer = COALESCE(?, expected_answer),
         is_correct = COALESCE(?, is_correct),
         char_id = COALESCE(?, char_id)
       WHERE id = ? AND review_id = ?`,
    );

    const tx = app.db.transaction(() => {
      for (const patch of body.items) {
        update.run(
          patch.questionType ?? null,
          patch.prompt ?? null,
          patch.studentAnswer ?? null,
          patch.expectedAnswer ?? null,
          patch.isCorrect === undefined ? null : patch.isCorrect ? 1 : 0,
          patch.charId === undefined ? null : patch.charId,
          patch.id,
          id,
        );
      }
    });
    tx();

    const loaded = loadReview(app.db, id);
    return loaded;
  });

  app.post('/:id/confirm', async (req, reply) => {
    const { id } = req.params as { id: string };
    const review = app.db
      .prepare('SELECT * FROM homework_reviews WHERE id = ?')
      .get(id) as ReviewRow | undefined;
    if (!review) return reply.notFound('review not found');
    if (review.status !== 'draft') {
      return reply.badRequest('review already confirmed or cancelled');
    }

    const allItems = app.db
      .prepare(`SELECT * FROM homework_review_items WHERE review_id = ? ORDER BY sort_index`)
      .all(id) as ItemRow[];
    const wrongItems = allItems.filter((item) => item.is_correct === 0);

    const nextReview = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const insertWrong = app.db.prepare(
      `INSERT INTO wrong_records
       (id, student_id, source, subject, question_type, title, prompt, given_answer, expected_answer,
        char_id, homework_item_id, next_review_at)
       VALUES (?, ?, 'homework', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const tx = app.db.transaction(() => {
      const wrongRecordIds = new Map<string, string>();
      for (const item of wrongItems) {
        const wrongId = nanoid(12);
        wrongRecordIds.set(item.id, wrongId);
        insertWrong.run(
          wrongId,
          review.student_id,
          review.subject,
          item.question_type,
          questionTitle(item.question_type, item.prompt),
          item.prompt,
          item.student_answer,
          item.expected_answer,
          item.char_id,
          item.id,
          nextReview,
        );
      }
      // Correct items are evidence too, so mastery isn't built from mistakes alone.
      for (const item of allItems) {
        appendAssessment(app.db, {
          studentId: review.student_id,
          knowledgePointId: mapToKnowledgePoint({
            subject: review.subject as Subject,
            questionType: item.question_type,
            grade: review.grade,
            term: review.term,
            prompt: item.prompt,
          }),
          subject: review.subject as Subject,
          source: 'homework',
          wrongRecordId: wrongRecordIds.get(item.id) ?? null,
          questionType: item.question_type,
          prompt: item.prompt,
          givenAnswer: item.student_answer,
          expectedAnswer: item.expected_answer,
          isCorrect: item.is_correct === 1,
          diagnosedBy: 'rule',
        });
      }
      app.db
        .prepare(
          `UPDATE homework_reviews SET status = 'confirmed', confirmed_at = datetime('now') WHERE id = ?`,
        )
        .run(id);
    });
    tx();

    const loaded = loadReview(app.db, id);
    return { review: loaded, wrongCount: wrongItems.length };
  });

  app.delete('/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const review = app.db
      .prepare('SELECT id, status FROM homework_reviews WHERE id = ?')
      .get(id) as { id: string; status: string } | undefined;
    if (!review) return reply.notFound('review not found');
    if (review.status === 'confirmed') {
      return reply.badRequest('cannot delete confirmed review');
    }
    app.db
      .prepare(`UPDATE homework_reviews SET status = 'cancelled' WHERE id = ?`)
      .run(id);
    return reply.code(204).send();
  });
}
