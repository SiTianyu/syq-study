import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { ExtractQuestionsResult, ExtractedQuestion, WrongRecord } from '@syq/shared';
import { appendAssessment } from '../db/assessments.js';
import { toWrongRecord, type WrongRow } from '../db/wrong-records.js';
import { imageMimeErrorMessage, resolveImageMime } from '../http/image-mime.js';
import { fieldValue } from '../http/multipart-fields.js';
import { saveImage } from '../images/store.js';
import { formatLlmClientError } from '../llm/errors.js';
import { extractQuestionsCached } from '../llm/index.js';
import { verifyEquation } from '../math/arithmetic.js';
import { mapToKnowledgePoint } from '../questions/knowledge-point-mapping.js';
import { parseSubject, questionTitle, resolveCharId } from '../questions/metadata.js';

interface StudentRow {
  id: string;
  grade: number;
  term: 'first' | 'second';
}

// Lenient compared to the LLM schema: prompt/type may be empty so a parent can
// record a manual or image-only question.
const CreateQuestionSchema = z.object({
  questionType: z.string().default('other'),
  prompt: z.string().default(''),
  expectedAnswer: z.string().default(''),
  relatedChar: z.string().optional(),
});
// The `questions` multipart field is a JSON array (matches the client's
// JSON.stringify(questions)).
const CreateQuestionsSchema = z.array(CreateQuestionSchema).min(1);

function getStudent(app: FastifyInstance, studentId: string): StudentRow | undefined {
  return app.db
    .prepare('SELECT id, grade, term FROM students WHERE id = ?')
    .get(studentId) as StudentRow | undefined;
}

export async function registerQuestionRoutes(app: FastifyInstance): Promise<void> {
  // Photo of printed questions → LLM pre-fill. Does NOT persist the image.
  app.post('/extract', async (req, reply): Promise<ExtractQuestionsResult> => {
    const data = await req.file();
    if (!data) return reply.badRequest('missing image file field "image"');

    const studentId = fieldValue(data.fields, 'studentId');
    if (!studentId) return reply.badRequest('missing studentId');
    const subject = parseSubject(fieldValue(data.fields, 'subject'));
    if (!subject) return reply.badRequest('invalid subject');
    const student = getStudent(app, studentId);
    if (!student) return reply.notFound('student not found');

    const buf = await data.toBuffer();
    const resolved = resolveImageMime(data.mimetype, data.filename);
    if (!resolved.ok) return reply.badRequest(imageMimeErrorMessage(resolved));

    try {
      const { result, cacheHit } = await extractQuestionsCached(
        {
          image: buf,
          mimeType: resolved.mime,
          grade: student.grade,
          term: student.term,
          subject,
        },
        app.log,
      );
      app.log.info({ cacheHit, count: result.questions.length }, 'extract-questions');
      // Map zod result → shared type, dropping absent optional keys for
      // exactOptionalPropertyTypes.
      const questions: ExtractedQuestion[] = result.questions.map((q) => ({
        questionType: q.questionType,
        prompt: q.prompt,
        expectedAnswer: q.expectedAnswer,
        ...(q.equation ? { equation: q.equation } : {}),
        // Only a disagreement is flagged: a missing or unreadable equation proves nothing.
        ...(subject === 'math' && q.equation && verifyEquation(q.equation, q.expectedAnswer) === 'mismatch'
          ? { answerUnverified: true }
          : {}),
        ...(q.relatedChar !== undefined ? { relatedChar: q.relatedChar } : {}),
        ...(q.bbox !== undefined ? { bbox: q.bbox } : {}),
      }));
      return { questions };
    } catch (err) {
      const message = formatLlmClientError(err, '题目识别');
      if (message.includes('LLM 未配置')) {
        return reply.code(503).send({ statusCode: 503, error: 'Service Unavailable', message });
      }
      app.log.error({ err }, 'extract-questions failed');
      return reply.code(502).send({ statusCode: 502, error: 'Bad Gateway', message });
    }
  });

  // Persist the image + one wrong_records row per question (source='manual').
  app.post('/', async (req, reply): Promise<WrongRecord[]> => {
    const data = await req.file();
    if (!data) return reply.badRequest('missing image file field "image"');

    const studentId = fieldValue(data.fields, 'studentId');
    if (!studentId) return reply.badRequest('missing studentId');
    const subject = parseSubject(fieldValue(data.fields, 'subject'));
    if (!subject) return reply.badRequest('invalid subject');
    const student = getStudent(app, studentId);
    if (!student) return reply.notFound('student not found');

    const rawQuestions = fieldValue(data.fields, 'questions');
    if (!rawQuestions) return reply.badRequest('missing questions');
    let questions: z.infer<typeof CreateQuestionsSchema>;
    try {
      questions = CreateQuestionsSchema.parse(JSON.parse(rawQuestions));
    } catch {
      return reply.badRequest('invalid questions payload');
    }

    const buf = await data.toBuffer();
    const resolved = resolveImageMime(data.mimetype, data.filename);
    if (!resolved.ok) return reply.badRequest(imageMimeErrorMessage(resolved));

    const { id: imageId } = saveImage(app.db, buf, resolved.mime);
    const nextReview = new Date().toISOString();
    const insert = app.db.prepare(
      `INSERT INTO wrong_records
       (id, student_id, source, subject, question_type, title, prompt, given_answer, expected_answer,
        char_id, image_id, next_review_at)
       VALUES (?, ?, 'manual', ?, ?, ?, ?, '', ?, ?, ?, ?)`,
    );

    const ids: string[] = [];
    const tx = app.db.transaction(() => {
      for (const q of questions) {
        const id = nanoid(12);
        ids.push(id);
        const charId =
          subject === 'chinese'
            ? resolveCharId(app.db, q.relatedChar, student.grade, student.term)
            : null;
        insert.run(
          id,
          student.id,
          subject,
          q.questionType,
          questionTitle(q.questionType, q.prompt),
          q.prompt,
          q.expectedAnswer,
          charId,
          imageId,
          nextReview,
        );
        // Captured as a wrong question, so it counts as a miss.
        appendAssessment(app.db, {
          studentId: student.id,
          knowledgePointId: mapToKnowledgePoint({
            subject,
            questionType: q.questionType,
            grade: student.grade,
            term: student.term,
            prompt: q.prompt,
          }),
          subject,
          source: 'manual',
          wrongRecordId: id,
          questionType: q.questionType,
          prompt: q.prompt,
          givenAnswer: '',
          expectedAnswer: q.expectedAnswer,
          isCorrect: false,
          diagnosedBy: 'rule',
        });
      }
    });
    tx();

    const rows = app.db
      .prepare(
        `SELECT * FROM wrong_records WHERE id IN (${ids.map(() => '?').join(', ')})
         ORDER BY last_missed_at DESC`,
      )
      .all(...ids) as WrongRow[];
    return reply.code(201).send(rows.map(toWrongRecord));
  });

  // Question bank: manually captured questions only.
  app.get('/', async (req, reply) => {
    const { studentId, subject: rawSubject } = req.query as {
      studentId?: string;
      subject?: string;
    };
    if (!studentId) return [];
    // Unlike uploads, an absent subject means "all" for reads.
    const subject = rawSubject === undefined ? undefined : parseSubject(rawSubject);
    if (subject === null) return reply.badRequest('invalid subject');
    const rows = app.db
      .prepare(
        `SELECT * FROM wrong_records WHERE student_id = ? AND source = 'manual'
         ${subject ? 'AND subject = ?' : ''} ORDER BY last_missed_at DESC`,
      )
      .all(...(subject ? [studentId, subject] : [studentId])) as WrongRow[];
    return rows.map(toWrongRecord);
  });
}
