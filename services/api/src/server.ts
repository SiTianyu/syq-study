import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import Fastify, { type FastifyInstance } from 'fastify';
import { config } from './config.js';
import { openDatabase, type DB } from './db/connection.js';
import { registerStudentRoutes } from './routes/students.js';
import { registerCharRoutes } from './routes/chars.js';
import { registerWordRoutes } from './routes/words.js';
import { registerExerciseRoutes } from './routes/exercises.js';
import { registerAttemptRoutes } from './routes/attempts.js';
import { registerWrongAnswerRoutes } from './routes/wrong-answers.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DB;
  }
}

export interface BuildOptions {
  db?: DB;
}

export async function buildServer(options: BuildOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL },
  });

  const db = options.db ?? openDatabase();
  app.decorate('db', db);
  app.addHook('onClose', async () => {
    db.close();
  });

  await app.register(sensible);
  await app.register(cors, { origin: true });

  app.get('/health', async () => ({ ok: true, ts: new Date().toISOString() }));

  await app.register(registerStudentRoutes, { prefix: '/api/students' });
  await app.register(registerCharRoutes, { prefix: '/api/chars' });
  await app.register(registerWordRoutes, { prefix: '/api/words' });
  await app.register(registerExerciseRoutes, { prefix: '/api/exercises' });
  await app.register(registerAttemptRoutes, { prefix: '/api/attempts' });
  await app.register(registerWrongAnswerRoutes, { prefix: '/api/wrong-answers' });

  return app;
}
