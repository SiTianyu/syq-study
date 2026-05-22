import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Word } from '@syq/shared';

const Query = z.object({
  grade: z.coerce.number().int().min(1).max(12).optional(),
  term: z.enum(['first', 'second']).optional(),
  unit: z.coerce.number().int().min(1).optional(),
  containsCharId: z.string().optional(),
});

interface WordRow {
  id: string;
  text: string;
  pinyin: string;
  grade: number;
  term: 'first' | 'second';
  unit: number;
  meaning: string | null;
}

interface WordCharRow {
  word_id: string;
  char_id: string;
  position: number;
}

export async function registerWordRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (req) => {
    const q = Query.parse(req.query);
    const where: string[] = [];
    const params: unknown[] = [];

    let join = '';
    if (q.containsCharId) {
      join = 'INNER JOIN word_chars wc ON wc.word_id = w.id';
      where.push('wc.char_id = ?');
      params.push(q.containsCharId);
    }
    if (q.grade != null) {
      where.push('w.grade = ?');
      params.push(q.grade);
    }
    if (q.term) {
      where.push('w.term = ?');
      params.push(q.term);
    }
    if (q.unit != null) {
      where.push('w.unit = ?');
      params.push(q.unit);
    }
    const sql = `SELECT DISTINCT w.* FROM words w ${join} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY w.grade, w.term, w.unit, w.id`;
    const rows = app.db.prepare(sql).all(...params) as WordRow[];

    const ids = rows.map((r) => r.id);
    const charsByWord = new Map<string, string[]>();
    if (ids.length) {
      const placeholders = ids.map(() => '?').join(',');
      const wcRows = app.db
        .prepare(
          `SELECT word_id, char_id, position FROM word_chars WHERE word_id IN (${placeholders}) ORDER BY word_id, position`,
        )
        .all(...ids) as WordCharRow[];
      for (const wc of wcRows) {
        const list = charsByWord.get(wc.word_id) ?? [];
        list.push(wc.char_id);
        charsByWord.set(wc.word_id, list);
      }
    }

    return rows.map<Word>((r) => ({
      id: r.id,
      text: r.text,
      pinyin: r.pinyin,
      grade: r.grade,
      term: r.term,
      unit: r.unit,
      charIds: charsByWord.get(r.id) ?? [],
      ...(r.meaning != null ? { meaning: r.meaning } : {}),
    }));
  });
}
