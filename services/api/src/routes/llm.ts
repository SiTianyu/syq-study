import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { MultipartFields } from '@fastify/multipart';

function fieldValue(fields: MultipartFields, name: string): string | undefined {
  const f = fields[name];
  if (!f) return undefined;
  const item = Array.isArray(f) ? f[0] : f;
  if (item && typeof item === 'object' && 'value' in item) {
    return String(item.value);
  }
  return undefined;
}
import type { ImportCharEntry, ImportPreview } from '@syq/shared';
import { formatLlmClientError } from '../llm/errors.js';
import { extractFromImageCached } from '../llm/index.js';
import { buildImportPreview } from '../import/upsert.js';
import { normalizePinyin } from '../import/pinyin.js';
import { imageMimeErrorMessage, resolveImageMime } from '../http/image-mime.js';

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

  app.post('/generate-similar', async (_req, reply) => {
    return reply.code(501).send({
      statusCode: 501,
      error: 'Not Implemented',
      message: '举一反三功能将在第四期实现',
    });
  });
}
