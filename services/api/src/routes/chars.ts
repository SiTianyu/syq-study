import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Char } from '@syq/shared';

const Query = z.object({
  grade: z.coerce.number().int().min(1).max(12).optional(),
  term: z.enum(['first', 'second']).optional(),
  unit: z.coerce.number().int().min(1).optional(),
});

interface CharRow {
  id: string;
  char: string;
  pinyin: string;
  grade: number;
  term: 'first' | 'second';
  unit: number;
  strokes: number | null;
  radical: string | null;
}

const toChar = (r: CharRow): Char => ({
  id: r.id,
  char: r.char,
  pinyin: r.pinyin,
  grade: r.grade,
  term: r.term,
  unit: r.unit,
  ...(r.strokes != null ? { strokes: r.strokes } : {}),
  ...(r.radical != null ? { radical: r.radical } : {}),
});

export async function registerCharRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (req) => {
    const q = Query.parse(req.query);
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.grade != null) {
      where.push('grade = ?');
      params.push(q.grade);
    }
    if (q.term) {
      where.push('term = ?');
      params.push(q.term);
    }
    if (q.unit != null) {
      where.push('unit = ?');
      params.push(q.unit);
    }
    const sql = `SELECT * FROM chars ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY grade, term, unit, id`;
    const rows = app.db.prepare(sql).all(...params) as CharRow[];
    return rows.map(toChar);
  });
}
