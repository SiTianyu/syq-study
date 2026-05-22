import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { Student } from '@syq/shared';

const StudentInput = z.object({
  name: z.string().min(1).max(50),
  age: z.number().int().min(5).max(20),
  grade: z.number().int().min(1).max(12),
  term: z.enum(['first', 'second']),
});

interface StudentRow {
  id: string;
  name: string;
  age: number;
  grade: number;
  term: 'first' | 'second';
  created_at: string;
  updated_at: string;
}

const toStudent = (r: StudentRow): Student => ({
  id: r.id,
  name: r.name,
  age: r.age,
  grade: r.grade,
  term: r.term,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function registerStudentRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async () => {
    const rows = app.db.prepare('SELECT * FROM students ORDER BY created_at').all() as StudentRow[];
    return rows.map(toStudent);
  });

  app.get<{ Params: { id: string } }>('/:id', async (req, reply) => {
    const row = app.db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id) as
      | StudentRow
      | undefined;
    if (!row) return reply.notFound();
    return toStudent(row);
  });

  app.post('/', async (req, reply) => {
    const input = StudentInput.parse(req.body);
    const id = nanoid(12);
    app.db
      .prepare(
        `INSERT INTO students (id, name, age, grade, term) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, input.name, input.age, input.grade, input.term);
    const row = app.db.prepare('SELECT * FROM students WHERE id = ?').get(id) as StudentRow;
    return reply.code(201).send(toStudent(row));
  });

  app.patch<{ Params: { id: string } }>('/:id', async (req, reply) => {
    const input = StudentInput.partial().parse(req.body);
    const fields = Object.entries(input);
    if (fields.length === 0) return reply.badRequest('no fields to update');
    const sets = fields.map(([k]) => `${k} = ?`).join(', ');
    const values = fields.map(([, v]) => v);
    const result = app.db
      .prepare(`UPDATE students SET ${sets}, updated_at = datetime('now') WHERE id = ?`)
      .run(...values, req.params.id);
    if (result.changes === 0) return reply.notFound();
    const row = app.db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id) as StudentRow;
    return toStudent(row);
  });
}
