import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import type { HomeworkReview, WrongRecord } from '@syq/shared';
import { openInMemory, type DB } from '../db/connection.js';
import { buildServer } from '../server.js';

const STUDENT_ID = 'stu-test';

const gradeHomework = vi.hoisted(() => vi.fn());

// Stub only the provider; routing, cache, reconciliation and persistence stay real.
// Doubao is the default LLM_PROVIDER.
vi.mock('../llm/providers/doubao.js', () => ({
  DoubaoProvider: class {
    gradeHomework = gradeHomework;
  },
}));

function multipart(boundary: string, fields: Array<[string, string]>, data: Buffer): Buffer {
  const chunks: Buffer[] = fields.map(([n, v]) =>
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${n}"\r\n\r\n${v}\r\n`),
  );
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="h.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
    ),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  return Buffer.concat(chunks);
}

describe('homework-reviews subject handling', () => {
  let app: FastifyInstance;
  let db: DB;

  beforeAll(async () => {
    gradeHomework.mockImplementation(async () => ({
      items: [
        // LLM wrongly says 12 is right; the program must flip it.
        {
          questionType: 'oral-calc',
          prompt: '8+5=□',
          studentAnswer: '12',
          expectedAnswer: '12',
          isCorrect: true,
        },
        {
          questionType: 'oral-calc',
          prompt: '15-□=7',
          studentAnswer: '8',
          expectedAnswer: '8',
          isCorrect: true,
        },
      ],
    }));
    db = openInMemory();
    db.prepare('INSERT INTO students (id, name, age, grade, term) VALUES (?, ?, ?, ?, ?)').run(
      STUDENT_ID,
      '测试',
      7,
      1,
      'first',
    );
    app = await buildServer({ db });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  async function grade(fields: Array<[string, string]>, bytes: string) {
    const boundary = `----test${nanoid(8)}`;
    return app.inject({
      method: 'POST',
      url: '/api/homework-reviews/grade',
      payload: multipart(boundary, [['studentId', STUDENT_ID], ...fields], Buffer.from(bytes)),
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    });
  }

  it('math: program verdict overrides the LLM, subject is stored and carried to wrong_records', async () => {
    const res = await grade([['subject', 'math']], 'math-image');
    expect(res.statusCode).toBe(201);
    const review = res.json() as HomeworkReview;
    expect(review.subject).toBe('math');
    expect(gradeHomework).toHaveBeenCalledWith(expect.objectContaining({ subject: 'math' }));
    expect(review.items.map((i) => i.isCorrect)).toEqual([false, true]);
    expect(review.items[0]!.expectedAnswer).toBe('13');
    expect(review.items[0]!.charId).toBeNull();

    const confirmed = await app.inject({
      method: 'POST',
      url: `/api/homework-reviews/${review.id}/confirm`,
      payload: {},
    });
    expect(confirmed.statusCode).toBe(200);
    const list = await app.inject({
      method: 'GET',
      url: `/api/wrong-records?studentId=${STUDENT_ID}&subject=math`,
    });
    const records = list.json() as WrongRecord[];
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ subject: 'math', source: 'homework', charId: null });

    // Confirm also records evidence for correct items, linking only the wrong one.
    const assessments = db
      .prepare(
        `SELECT knowledge_point_id, is_correct, wrong_record_id, source, diagnosed_by
         FROM assessment_records WHERE student_id = ? ORDER BY is_correct`,
      )
      .all(STUDENT_ID);
    expect(assessments).toEqual([
      { knowledge_point_id: 'math.g1.add20', is_correct: 0, wrong_record_id: records[0]!.id, source: 'homework', diagnosed_by: 'rule' },
      { knowledge_point_id: 'math.g1.add20', is_correct: 1, wrong_record_id: null, source: 'homework', diagnosed_by: 'rule' },
    ]);
    expect(
      db
        .prepare('SELECT mastery_score, evidence_count FROM mastery_records WHERE student_id = ?')
        .get(STUDENT_ID),
    ).toEqual({ mastery_score: 50, evidence_count: 2 });
  });

  it('chinese (default) leaves the LLM verdict untouched, and the same image does not share a cache entry across subjects', async () => {
    const calls = gradeHomework.mock.calls.length;
    const res = await grade([], 'math-image');
    expect(res.statusCode).toBe(201);
    const review = res.json() as HomeworkReview;
    expect(review.subject).toBe('chinese');
    expect(review.items.map((i) => i.isCorrect)).toEqual([true, true]);
    expect(gradeHomework.mock.calls.length).toBe(calls + 1);
  });

  it('rejects an invalid subject with 400', async () => {
    const res = await grade([['subject', 'art']], 'x');
    expect(res.statusCode).toBe(400);
  });
});
