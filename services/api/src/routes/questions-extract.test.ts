import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ExtractQuestionsResult } from '@syq/shared';
import { openInMemory } from '../db/connection.js';
import { buildServer } from '../server.js';

const extracted = vi.hoisted(() => ({
  questions: [] as Array<Record<string, unknown>>,
}));

vi.mock('../llm/index.js', async (orig) => ({
  ...(await orig<typeof import('../llm/index.js')>()),
  extractQuestionsCached: vi.fn(async () => ({ result: { questions: extracted.questions }, cacheHit: false })),
}));

const STUDENT_ID = 'stu-extract';
const BOUNDARY = '----extract';

function body(subject: string): Buffer {
  const text = (name: string, value: string): string =>
    `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
  return Buffer.concat([
    Buffer.from(text('studentId', STUDENT_ID) + text('subject', subject)),
    Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="image"; filename="q.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
    Buffer.from('fake-jpeg'),
    Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
  ]);
}

describe('POST /api/questions/extract — equation verification', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const db = openInMemory();
    db.prepare('INSERT INTO students (id, name, age, grade, term) VALUES (?, ?, ?, ?, ?)').run(
      STUDENT_ID,
      '测试',
      9,
      3,
      'first',
    );
    app = await buildServer({ db });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  async function extract(subject: string): Promise<ExtractQuestionsResult> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/questions/extract',
      payload: body(subject),
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    });
    expect(res.statusCode).toBe(200);
    return res.json() as ExtractQuestionsResult;
  }

  it.each<[string, { equation?: string; expectedAnswer: string }, boolean | undefined]>([
    ['equation agrees', { equation: '20÷5+1=□', expectedAnswer: '5' }, undefined],
    ['equation disagrees', { equation: '20÷5-1=□', expectedAnswer: '5' }, true],
    ['equation unreadable', { equation: '路长÷间隔', expectedAnswer: '5' }, undefined],
    ['no equation', { expectedAnswer: '5' }, undefined],
  ])('math: %s', async (_name, fields, unverified) => {
    extracted.questions = [{ questionType: 'thinking', prompt: '植树问题', ...fields }];
    const [q] = (await extract('math')).questions;
    expect(q?.answerUnverified).toBe(unverified);
    expect(q?.equation).toBe(fields.equation);
  });

  it('chinese questions are never flagged', async () => {
    extracted.questions = [{ questionType: 'fill-blank', prompt: '春', expectedAnswer: '5', equation: '1+1=□' }];
    expect((await extract('chinese')).questions[0]?.answerUnverified).toBeUndefined();
  });
});
