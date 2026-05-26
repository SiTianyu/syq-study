import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ImportCharEntry, ImportConfirmInput, ImportPreview } from '@syq/shared';
import { parseMarkdown } from '../import/markdown.js';
import { buildImportPreview, confirmImport } from '../import/upsert.js';
import { normalizePinyin } from '../import/pinyin.js';

const MarkdownBody = z.object({
  text: z.string().min(1),
  grade: z.coerce.number().int().min(1).max(12).optional(),
  term: z.enum(['first', 'second']).optional(),
  unit: z.coerce.number().int().min(1).optional(),
});

const ConfirmBody = z.object({
  grade: z.number().int().min(1).max(12),
  term: z.enum(['first', 'second']),
  unit: z.number().int().min(1),
  entries: z.array(
    z.object({
      char: z.string().min(1).max(4),
      pinyin: z.string().min(1),
      words: z.array(z.string()),
      unit: z.number().int().min(1).optional(),
      strokes: z.number().int().optional(),
      radical: z.string().optional(),
    }),
  ),
});

export async function registerImportRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: z.infer<typeof MarkdownBody> }>(
    '/markdown',
    async (req): Promise<ImportPreview> => {
      const body = MarkdownBody.parse(req.body);
      const parseOpts: Parameters<typeof parseMarkdown>[1] = {};
      if (body.grade != null) parseOpts.defaultGrade = body.grade;
      if (body.term) parseOpts.defaultTerm = body.term;
      if (body.unit != null) parseOpts.defaultUnit = body.unit;
      const parsed = parseMarkdown(body.text, parseOpts);
      const entries = parsed.entries.map((e) => ({
        ...e,
        pinyin: normalizePinyin(e.pinyin),
      }));
      return buildImportPreview(app.db, {
        grade: parsed.grade,
        term: parsed.term,
        unit: parsed.unit,
      }, entries);
    },
  );

  app.post<{ Body: ImportConfirmInput }>(
    '/confirm',
    async (req) => {
      const body = ConfirmBody.parse(req.body);
      const entries = body.entries.map((e) => {
        const entry: ImportCharEntry = {
          char: e.char,
          pinyin: normalizePinyin(e.pinyin),
          words: e.words,
        };
        if (e.unit != null) entry.unit = e.unit;
        if (e.strokes != null) entry.strokes = e.strokes;
        if (e.radical) entry.radical = e.radical;
        return entry;
      });
      const result = confirmImport(
        app.db,
        { grade: body.grade, term: body.term, unit: body.unit },
        entries,
      );
      return result;
    },
  );
}
