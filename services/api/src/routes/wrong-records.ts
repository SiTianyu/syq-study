import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { toWrongRecord, type WrongRow } from '../db/wrong-records.js';

const ALLOWED_SOURCES = ['practice', 'homework', 'manual'] as const;

// Wider than parseSubject (which stays strict for the LLM routes): English rows are readable but not diagnosable.
const ALLOWED_SUBJECTS = ['chinese', 'math', 'english'] as const;

const Query = z.object({
  studentId: z.string(),
  includeResolved: z.coerce.boolean().optional().default(false),
  // Comma-separated source filter, e.g. "practice,homework". Omit for all sources.
  source: z.string().optional(),
  subject: z.string().optional(),
});

function parseSources(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is (typeof ALLOWED_SOURCES)[number] =>
      (ALLOWED_SOURCES as readonly string[]).includes(s),
    );
}

export async function registerWrongRecordRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (req, reply) => {
    const q = Query.parse(req.query);
    const subject = q.subject;
    if (subject !== undefined && !(ALLOWED_SUBJECTS as readonly string[]).includes(subject)) {
      return reply.badRequest('invalid subject');
    }
    const sources = parseSources(q.source);

    const where: string[] = ['student_id = ?'];
    const params: unknown[] = [q.studentId];
    if (!q.includeResolved) where.push('resolved_at IS NULL');
    if (sources.length > 0) {
      where.push(`source IN (${sources.map(() => '?').join(', ')})`);
      params.push(...sources);
    }

    if (subject) {
      where.push('subject = ?');
      params.push(subject);
    }

    const rows = app.db
      .prepare(
        `SELECT * FROM wrong_records WHERE ${where.join(' AND ')} ORDER BY last_missed_at DESC`,
      )
      .all(...params) as WrongRow[];
    return rows.map(toWrongRecord);
  });
}
