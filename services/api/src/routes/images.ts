import { createReadStream } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { loadImage } from '../images/store.js';

export async function registerImageRoutes(app: FastifyInstance): Promise<void> {
  // Stream a persisted image by id. Files have no extension on disk; the MIME
  // comes from the `images` table, so we set it explicitly rather than relying
  // on @fastify/static's extension-based content type.
  app.get('/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const found = loadImage(app.db, id);
    if (!found) return reply.notFound('image not found');
    reply.type(found.mime);
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    return reply.send(createReadStream(found.path));
  });
}
