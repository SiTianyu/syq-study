import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import sensible from '@fastify/sensible';
import staticPlugin from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { config } from './config.js';
import { openDatabase, type DB } from './db/connection.js';
import { registerStudentRoutes } from './routes/students.js';
import type { AgentProvider } from './agent/types.js';
import { registerDiagnosisRoutes } from './routes/diagnoses.js';
import { registerCharRoutes } from './routes/chars.js';
import { registerWordRoutes } from './routes/words.js';
import { registerExerciseRoutes } from './routes/exercises.js';
import { registerAttemptRoutes } from './routes/attempts.js';
import { registerWrongRecordRoutes } from './routes/wrong-records.js';
import { registerHomeworkReviewRoutes } from './routes/homework-reviews.js';
import { registerImageRoutes } from './routes/images.js';
import { registerImportRoutes } from './routes/import.js';
import { registerLlmRoutes } from './routes/llm.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerQuestionRoutes } from './routes/questions.js';
import { registerEnglishRoutes } from './routes/english.js';
import { registerMathWorksheetRoutes } from './routes/math-worksheets.js';
import { registerMathDrillRoutes } from './routes/math-drills.js';
import type { LlmProvider } from './llm/index.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DB;
  }
}

export interface BuildOptions {
  db?: DB;
  /** Diagnosis-loop LLM; tests inject a scripted fake. Defaults to the env-selected provider. */
  provider?: AgentProvider;
  /** Worksheet question writer; same seam for the same reason. */
  thinkingProvider?: Pick<LlmProvider, 'generateThinkingQuestions'>;
}

export async function buildServer(options: BuildOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL },
    bodyLimit: 10 * 1024 * 1024,
  });

  const db = options.db ?? openDatabase();
  app.decorate('db', db);
  app.addHook('onClose', async () => {
    db.close();
  });

  await app.register(sensible);
  await app.register(cors, { origin: true });
  await app.register(multipart, {
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  });
  await app.register(rateLimit, {
    max: 30,
    timeWindow: '1 minute',
    allowList: (req) => !req.url.startsWith('/api/llm'),
  });

  app.get('/health', async () => ({ ok: true, ts: new Date().toISOString() }));

  await app.register(registerStudentRoutes, { prefix: '/api/students' });
  await app.register(registerProfileRoutes, { prefix: '/api/students' });
  await app.register(registerCharRoutes, { prefix: '/api/chars' });
  await app.register(registerWordRoutes, { prefix: '/api/words' });
  await app.register(registerExerciseRoutes, { prefix: '/api/exercises' });
  await app.register(registerAttemptRoutes, { prefix: '/api/attempts' });
  await app.register(registerWrongRecordRoutes, { prefix: '/api/wrong-records' });
  await app.register(registerHomeworkReviewRoutes, { prefix: '/api/homework-reviews' });
  await app.register(registerQuestionRoutes, { prefix: '/api/questions' });
  await app.register(registerEnglishRoutes, { prefix: '/api/english' });
  await app.register(registerMathWorksheetRoutes, {
    prefix: '/api/math',
    ...(options.thinkingProvider ? { provider: options.thinkingProvider } : {}),
  });
  await app.register(registerMathDrillRoutes, { prefix: '/api/math/drill' });
  await app.register(registerImageRoutes, { prefix: '/api/images' });
  await app.register(registerImportRoutes, { prefix: '/api/import' });
  await app.register(registerLlmRoutes, { prefix: '/api/llm' });
  await app.register(registerDiagnosisRoutes, {
    prefix: '/api/diagnoses',
    ...(options.provider ? { provider: options.provider } : {}),
  });

  // Optional: serve a built Web bundle (`expo export -p web`) at `/` with SPA fallback.
  // Routes above match first; static only handles the rest. /api/* and /health are
  // never shadowed because Fastify's router resolves them before falling through.
  if (config.WEB_DIR) {
    const webDir = resolve(config.WEB_DIR);
    const indexHtml = resolve(webDir, 'index.html');
    if (existsSync(indexHtml)) {
      await app.register(staticPlugin, { root: webDir, prefix: '/' });
      app.setNotFoundHandler((req, reply) => {
        if (req.method === 'GET' && !req.url.startsWith('/api') && req.url !== '/health') {
          return reply.type('text/html').sendFile('index.html');
        }
        return reply.code(404).send({
          statusCode: 404,
          error: 'Not Found',
          message: `Route ${req.method} ${req.url} not found`,
        });
      });
      app.log.info({ webDir }, 'serving static web bundle');
    } else {
      app.log.warn({ webDir }, 'WEB_DIR set but index.html missing; not serving static');
    }
  }

  return app;
}
