import type { FastifyInstance } from 'fastify';
import { buildProfile } from '../learning/profile.js';
import { parseSubject } from '../questions/metadata.js';

export async function registerProfileRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string }; Querystring: { subject?: string } }>(
    '/:id/profile',
    async (req, reply) => {
      const subject = parseSubject(req.query.subject);
      if (!subject) return reply.badRequest('invalid subject');
      const student = app.db.prepare('SELECT id FROM students WHERE id = ?').get(req.params.id);
      if (!student) return reply.notFound('student not found');
      return buildProfile(app.db, req.params.id, subject);
    },
  );
}
