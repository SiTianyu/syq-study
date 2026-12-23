import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ImportCharEntry, ImportPreview } from '@syq/shared';
import { formatLlmClientError } from '../llm/errors.js';
import { extractFromImageCached, generateSimilarCached } from '../llm/index.js';
import { z } from 'zod';
import { getKnowledgePoint } from '../agent/candidates.js';
import { toDiagnosableRecord, type WrongRow } from '../db/wrong-records.js';
import { mapToKnowledgePoint } from '../questions/knowledge-point-mapping.js';
import { buildImportPreview } from '../import/upsert.js';
import { normalizePinyin } from '../import/pinyin.js';
import { imageMimeErrorMessage, resolveImageMime } from '../http/image-mime.js';
import { fieldValue } from '../http/multipart-fields.js';

const GenerateSimilarBody = z.object({
  wrongRecordId: z.string().min(1),
  count: z.number().int().min(1).max(5).default(3),
});

export async function registerLlmRoutes(app: FastifyInstance): Promise<void> {
  app.post('/extract-from-image', async (req, reply): Promise<ImportPreview> => {
    const data = await req.file();
    if (!data) {
      return reply.badRequest('missing image file field "image"');
    }

    const grade = Number(fieldValue(data.fields, 'grade') ?? 1);
    const term = (fieldValue(data.fields, 'term') ?? 'first') as 'first' | 'second';
    const unit = Number(fieldValue(data.fields, 'unit') ?? 1);
    const schema = (fieldValue(data.fields, 'schema') ?? 'word-list') as
      | 'word-list'
      | 'exercise-from-photo';

    if (!Number.isFinite(grade) || grade < 1 || grade > 12) {
      return reply.badRequest('invalid grade');
    }
    if (term !== 'first' && term !== 'second') {
      return reply.badRequest('invalid term');
    }
    if (schema !== 'word-list') {
      return reply.badRequest('only schema word-list is supported in phase 2');
    }

    const buf = await data.toBuffer();
    const resolved = resolveImageMime(data.mimetype, data.filename);
    if (!resolved.ok) {
      return reply.badRequest(imageMimeErrorMessage(resolved));
    }
    const mime = resolved.mime;

    try {
      const { result, cacheHit } = await extractFromImageCached(
        { image: buf, mimeType: mime, grade, term, schema },
        app.log,
      );
      app.log.info({ cacheHit, sha256: createHash('sha256').update(buf).digest('hex').slice(0, 12) }, 'extract-from-image');

      const entries: ImportCharEntry[] = result.entries.map((e) => ({
        char: e.char.length === 1 ? e.char : [...e.char][0]!,
        pinyin: normalizePinyin(e.pinyin),
        words: e.words,
        unit,
      }));

      return buildImportPreview(app.db, { grade, term, unit }, entries);
    } catch (err) {
      const message = formatLlmClientError(err, '图片识别');
      if (message.includes('LLM 未配置')) {
        return reply.code(503).send({
          statusCode: 503,
          error: 'Service Unavailable',
          message,
        });
      }
      app.log.error({ err }, 'extract-from-image failed');
      return reply.code(502).send({
        statusCode: 502,
        error: 'Bad Gateway',
        message,
      });
    }
  });

  // Stateless variant generation for one wrong record (the diagnosis agent has its own tool for this).
  app.post('/generate-similar', async (req, reply) => {
    const body = GenerateSimilarBody.safeParse(req.body);
    if (!body.success) return reply.badRequest('invalid body: wrongRecordId required, count 1-5');

    const wrong = app.db
      .prepare('SELECT * FROM wrong_records WHERE id = ?')
      .get(body.data.wrongRecordId) as WrongRow | undefined;
    if (!wrong) return reply.notFound('wrong record not found');
    const student = app.db
      .prepare('SELECT grade, term FROM students WHERE id = ?')
      .get(wrong.student_id) as { grade: number; term: 'first' | 'second' } | undefined;
    if (!student) return reply.notFound('student not found');

    const wrongRecord = toDiagnosableRecord(wrong);
    if (!wrongRecord) return reply.badRequest('该学科暂不支持举一反三');
    const kpId = mapToKnowledgePoint({
      subject: wrongRecord.subject,
      questionType: wrongRecord.questionType,
      grade: student.grade,
      term: student.term,
      prompt: wrongRecord.prompt,
    });
    const knowledgePoint = getKnowledgePoint(app.db, kpId);
    if (!knowledgePoint) return reply.notFound('knowledge point not found');

    try {
      const { result, cacheHit } = await generateSimilarCached(
        { wrongRecord, knowledgePoint, count: body.data.count, ...student },
        app.log,
      );
      app.log.info({ cacheHit, count: result.questions.length }, 'generate-similar');
      return { questions: result.questions };
    } catch (err) {
      const message = formatLlmClientError(err, '生成变式题');
      if (message.includes('LLM 未配置')) {
        return reply.code(503).send({ statusCode: 503, error: 'Service Unavailable', message });
      }
      app.log.error({ err }, 'generate-similar failed');
      return reply.code(502).send({ statusCode: 502, error: 'Bad Gateway', message });
    }
  });
}
