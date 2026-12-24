import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { parseWordList, type EnglishImportResult, type EnglishWord } from '@syq/shared';
import { recordEnglishCorrect, recordEnglishMiss } from '../db/english-wrong-records.js';

interface WordRow {
  id: string;
  word: string;
  meaning: string;
}

const WordsQuery = z.object({
  studentId: z.string(),
  mode: z.enum(['all', 'review']).default('all'),
  limit: z.coerce.number().int().min(1).max(50).default(8),
});

const NewWord = z.object({
  word: z.string().trim().min(1),
  meaning: z.string().trim().min(1),
});

const ImportBody = z.object({ text: z.string().max(100_000) });

const Results = z.object({
  studentId: z.string(),
  results: z
    .array(
      z.object({
        wordId: z.string(),
        correct: z.boolean(),
        givenMeaning: z.string().optional(),
      }),
    )
    .max(200),
});

const toWord = (r: WordRow): EnglishWord => ({ id: r.id, word: r.word, meaning: r.meaning });

export async function registerEnglishRoutes(app: FastifyInstance): Promise<void> {
  app.get('/words', async (req) => {
    const q = WordsQuery.parse(req.query);
    if (q.mode === 'review') {
      const rows = app.db
        .prepare(
          `SELECT DISTINCT w.id, w.word, w.meaning FROM english_words w
           JOIN wrong_records r ON r.prompt = w.word COLLATE NOCASE
           WHERE r.student_id = ? AND r.subject = 'english' AND r.source = 'practice'
             AND r.resolved_at IS NULL
           LIMIT ?`,
        )
        .all(q.studentId, q.limit) as WordRow[];
      return rows.map(toWord);
    }
    const rows = app.db
      .prepare('SELECT id, word, meaning FROM english_words ORDER BY RANDOM() LIMIT ?')
      .all(q.limit) as WordRow[];
    return rows.map(toWord);
  });

  app.get('/words/all', async () => {
    const rows = app.db
      .prepare('SELECT id, word, meaning FROM english_words ORDER BY created_at, word')
      .all() as WordRow[];
    return rows.map(toWord);
  });

  app.post('/words', async (req, reply) => {
    const parsed = NewWord.safeParse(req.body);
    if (!parsed.success) return reply.badRequest('word and meaning are required');
    const { word, meaning } = parsed.data;
    const exists = app.db.prepare('SELECT 1 FROM english_words WHERE word = ?').get(word);
    if (exists) return reply.conflict('该单词已存在');
    const id = nanoid(10);
    app.db.prepare('INSERT INTO english_words (id, word, meaning) VALUES (?, ?, ?)').run(id, word, meaning);
    return reply.code(201).send({ id, word, meaning } satisfies EnglishWord);
  });

  app.post('/words/import', async (req, reply) => {
    const parsed = ImportBody.safeParse(req.body);
    if (!parsed.success) return reply.badRequest('text is required');
    const { words, invalid } = parseWordList(parsed.data.text);
    // Existing words keep their meaning; the parent can't overwrite by re-pasting.
    const insert = app.db.prepare(
      'INSERT OR IGNORE INTO english_words (id, word, meaning) VALUES (?, ?, ?)',
    );
    let added = 0;
    app.db.transaction(() => {
      for (const w of words) added += insert.run(nanoid(10), w.word, w.meaning).changes;
    })();
    return { added, duplicates: words.length - added, invalid } satisfies EnglishImportResult;
  });

  // wrong_records reference a word by its text, not an FK, so existing misses are unaffected.
  app.delete('/words/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { changes } = app.db.prepare('DELETE FROM english_words WHERE id = ?').run(id);
    if (changes === 0) return reply.notFound('word not found');
    return reply.code(204).send();
  });

  app.post('/results', async (req, reply) => {
    const parsed = Results.safeParse(req.body);
    if (!parsed.success) return reply.badRequest('invalid results');
    const { studentId, results } = parsed.data;
    const lookup = app.db.prepare('SELECT id, word, meaning FROM english_words WHERE id = ?');
    app.db.transaction(() => {
      for (const r of results) {
        const w = lookup.get(r.wordId) as WordRow | undefined;
        if (!w) continue;
        if (r.correct) recordEnglishCorrect(app.db, studentId, w.word);
        else
          recordEnglishMiss(app.db, {
            studentId,
            word: w.word,
            meaning: w.meaning,
            givenMeaning: r.givenMeaning ?? '',
          });
      }
    })();
    return reply.code(204).send();
  });
}
