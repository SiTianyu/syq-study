import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ProfileNode, StudentProfile } from '@syq/shared';
import { appendAssessment, recomputeMastery } from '../db/assessments.js';
import { applySchema, openInMemory, type DB } from '../db/connection.js';
import { seedKnowledgePoints } from '../learning/knowledge-points.js';
import { buildServer } from '../server.js';

const STUDENT_ID = 'stu-test';

function find(nodes: ProfileNode[], id: string): ProfileNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = find(n.children, id);
    if (hit) return hit;
  }
  return undefined;
}

describe('profile route + assessment writes', () => {
  let app: FastifyInstance;
  let db: DB;
  let charId: string;

  beforeAll(async () => {
    db = openInMemory();
    db.prepare('INSERT INTO students (id, name, age, grade, term) VALUES (?, ?, ?, ?, ?)').run(
      STUDENT_ID,
      '测试',
      7,
      1,
      'first',
    );
    charId = 'c1';
    db.prepare(
      'INSERT INTO chars (id, char, pinyin, grade, term, unit) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(charId, '春', 'chūn', 1, 'first', 1);
    app = await buildServer({ db });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  const attempt = (correct: boolean, extra: Record<string, unknown> = {}) =>
    app.inject({
      method: 'POST',
      url: '/api/attempts',
      payload: {
        studentId: STUDENT_ID,
        exerciseId: 'x',
        exerciseType: 'word-formation',
        charId,
        correct,
        givenAnswer: 'a',
        expectedAnswer: 'b',
        durationMs: 1000,
        ...extra,
      },
    });

  const profile = async (qs = ''): Promise<StudentProfile> =>
    (await app.inject({ method: 'GET', url: `/api/students/${STUDENT_ID}/profile${qs}` })).json();

  it('loads knowledge points on a fresh schema, idempotently', () => {
    const count = () => (db.prepare('SELECT COUNT(*) AS n FROM knowledge_points').get() as { n: number }).n;
    const before = count();
    expect(before).toBeGreaterThan(30);
    seedKnowledgePoints(db);
    applySchema(db);
    expect(count()).toBe(before);
  });

  it('shows everything as unassessed before any evidence', async () => {
    const p = await profile();
    expect(p.subject).toBe('chinese');
    expect(p.roots.map((r) => r.id)).toEqual(['chinese']);
    const words = find(p.roots, 'chinese.g1.words')!;
    expect(words).toMatchObject({ level: 'unassessed', masteryScore: null, evidenceCount: 0, trend: [] });
  });

  it('a practice attempt appends an assessment and mastery, linking the wrong record on a miss', async () => {
    expect((await attempt(false, { hintCount: 0, difficulty: 3 })).statusCode).toBe(201);
    expect((await attempt(true)).statusCode).toBe(201);

    const rows = db
      .prepare(
        `SELECT knowledge_point_id AS kp, is_correct AS ok, source, independent, difficulty, wrong_record_id AS wid, diagnosed_by AS by, error_type AS et
         FROM assessment_records ORDER BY rowid`,
      )
      .all() as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ kp: 'chinese.g1.words', ok: 0, source: 'practice', independent: 1, difficulty: 3, by: 'rule', et: null });
    expect(rows[0]!.wid).toBeTruthy();
    expect(rows[1]).toMatchObject({ ok: 1, wid: null, difficulty: 2 });

    // weights 1.2 (hard, wrong) vs 1 (right) → 100/2.2
    const m = db.prepare('SELECT * FROM mastery_records').get() as Record<string, unknown>;
    expect(m).toMatchObject({ student_id: STUDENT_ID, knowledge_point_id: 'chinese.g1.words', evidence_count: 2, confidence: 0.25 });
    expect(m.mastery_score as number).toBeCloseTo(45.5, 1);
  });

  it('profile returns mastery, a one-point trend for today, and rolls up to parents', async () => {
    const p = await profile('?subject=chinese');
    const words = find(p.roots, 'chinese.g1.words')!;
    expect(words).toMatchObject({ level: 'red', evidenceCount: 2, confidence: 0.25 });
    expect(words.masteryScore).toBeCloseTo(45.5, 1);
    expect(words.trend).toHaveLength(1);
    expect(words.trend[0]).toMatchObject({ date: new Date().toISOString().slice(0, 10), evidenceCount: 2 });

    const grade = find(p.roots, 'chinese.g1')!;
    expect(grade.level).toBe('red');
    expect(grade.masteryScore).toBeCloseTo(45.5, 1);
    expect(find(p.roots, 'chinese.g1.pinyin')!.level).toBe('unassessed');
  });

  it('scopes by subject and validates input', async () => {
    const math = await profile('?subject=math');
    expect(math.roots.map((r) => r.id)).toEqual(['math']);
    expect(find(math.roots, 'math.g1.add20')!.level).toBe('unassessed');
    expect(find(math.roots, 'chinese')).toBeUndefined();

    expect((await app.inject({ method: 'GET', url: `/api/students/${STUDENT_ID}/profile?subject=art` })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/students/nope/profile' })).statusCode).toBe(404);
  });

  it('a parent correction overrides the rule row in mastery but both rows stay stored', () => {
    const wrong = db.prepare('SELECT id FROM wrong_records').get() as { id: string };
    appendAssessment(db, {
      studentId: STUDENT_ID,
      knowledgePointId: 'chinese.g1.words',
      subject: 'chinese',
      source: 'practice',
      wrongRecordId: wrong.id,
      questionType: 'word-formation',
      prompt: 'b',
      givenAnswer: 'a',
      expectedAnswer: 'b',
      isCorrect: true,
      diagnosedBy: 'parent',
    });
    expect((db.prepare('SELECT COUNT(*) AS n FROM assessment_records').get() as { n: number }).n).toBe(3);
    const m = db.prepare('SELECT mastery_score AS s, evidence_count AS n FROM mastery_records').get();
    expect(m).toEqual({ s: 100, n: 2 });
  });

  it('recomputeMastery rebuilds a deleted mastery row from the evidence log', () => {
    db.prepare('DELETE FROM mastery_records').run();
    recomputeMastery(db, STUDENT_ID, 'chinese.g1.words');
    expect(db.prepare('SELECT mastery_score AS s FROM mastery_records').get()).toEqual({ s: 100 });
  });
});
