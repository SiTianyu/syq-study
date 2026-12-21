import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DiagnosisDetail } from '@syq/shared';
import { newSession, ScriptedProvider, seedWrongRecord, type ScriptedTurn } from '../agent/scripted-provider.js';
import { openInMemory, type DB } from '../db/connection.js';
import { buildServer } from '../server.js';

const DIAGNOSE: ScriptedTurn = {
  tool: 'record_diagnosis',
  args: { knowledgePointId: 'math.g1.add20', errorType: 'calculation', confidence: 0.4, evidence: '进位失误' },
};
const FINISH: ScriptedTurn = { tool: 'finish', args: { summary: '更像是粗心，建议再练两道同类题。' } };
const ASK: ScriptedTurn = {
  tool: 'ask_parent',
  args: { questions: [{ question: '8加2等于几？', purpose: '看凑十' }] },
};
const VARIANTS = {
  questions: [
    { questionType: 'oral-calc', prompt: '7+6=□', expectedAnswer: '13', difficulty: 2 as const },
    { questionType: 'oral-calc', prompt: '9+4=□', expectedAnswer: '13', difficulty: 1 as const },
  ],
};

async function boot(script: ScriptedTurn[]): Promise<{
  app: FastifyInstance;
  db: DB;
  wrongRecordId: string;
  studentId: string;
}> {
  const db = openInMemory();
  const { studentId, wrongRecordId } = seedWrongRecord(db);
  const app = await buildServer({ db, provider: new ScriptedProvider(script, VARIANTS) });
  await app.ready();
  return { app, db, wrongRecordId, studentId };
}

async function until(app: FastifyInstance, id: string, status: string): Promise<DiagnosisDetail> {
  for (let i = 0; i < 100; i++) {
    const res = await app.inject({ method: 'GET', url: `/api/diagnoses/${id}` });
    const detail = res.json<DiagnosisDetail>();
    if (detail.session.status === status) return detail;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`session never reached ${status}`);
}

async function create(app: FastifyInstance, wrongRecordId: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/diagnoses', payload: { wrongRecordId } });
  expect(res.statusCode).toBe(202);
  return res.json<{ sessionId: string }>().sessionId;
}

describe('POST /api/diagnoses', () => {
  let app: FastifyInstance;
  afterAll(async () => {
    await app?.close();
  });

  it('returns 202 and runs the loop in the background to completion', async () => {
    const ctx = await boot([{ tool: 'get_learning_context', args: {} }, DIAGNOSE, FINISH]);
    app = ctx.app;
    const id = await create(app, ctx.wrongRecordId);

    const detail = await until(app, id, 'completed');
    expect(detail.session).toMatchObject({
      knowledgePointId: 'math.g1.add20',
      errorType: 'calculation',
      parentSummary: '更像是粗心，建议再练两道同类题。',
    });
    expect(detail.trajectory.map((t) => t.role)).toEqual(['assistant', 'tool', 'assistant', 'tool', 'assistant', 'tool']);
    expect(detail.trajectory[0]!.summary).toBe('调用 get_learning_context');
    expect(detail.parentCorrection).toBeNull();
  });

  it('404s on an unknown wrong record, 400 without a body', async () => {
    const ctx = await boot([]);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/diagnoses', payload: { wrongRecordId: 'nope' } })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/diagnoses', payload: {} })).statusCode).toBe(400);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/diagnoses/nope' })).statusCode).toBe(404);
    await ctx.app.close();
  });

  it('409s while a session for the same record is in flight', async () => {
    const ctx = await boot([ASK]);
    const id = await create(ctx.app, ctx.wrongRecordId);
    await until(ctx.app, id, 'awaiting_parent');
    const again = await ctx.app.inject({ method: 'POST', url: '/api/diagnoses', payload: { wrongRecordId: ctx.wrongRecordId } });
    expect(again.statusCode).toBe(409);
    expect(again.json<{ sessionId: string }>().sessionId).toBe(id);
    await ctx.app.close();
  });

  it('surfaces a provider failure on the session', async () => {
    const ctx = await boot([{ error: new Error('LLM_NOT_CONFIGURED: set ARK_API_KEY') }]);
    const id = await create(ctx.app, ctx.wrongRecordId);
    const detail = await until(ctx.app, id, 'failed');
    expect(detail.session.errorMessage).toContain('LLM 未配置');
    await ctx.app.close();
  });

  it('marks sessions left running by a previous process as failed on startup', async () => {
    const db = openInMemory();
    const { studentId, wrongRecordId } = seedWrongRecord(db);
    const id = newSession(db, studentId, wrongRecordId);
    const app = await buildServer({ db, provider: new ScriptedProvider([]) });
    await app.ready();
    const detail = await until(app, id, 'failed');
    expect(detail.session.errorMessage).toContain('重启');
    await app.close();
  });
});

describe('parent answers', () => {
  it('waits for every probe, then resumes with one parent_input step', async () => {
    const ctx = await boot([
      {
        tool: 'ask_parent',
        args: {
          questions: [
            { question: '8加2等于几？', purpose: '凑十' },
            { question: '13减3等于几？', purpose: '破十' },
          ],
        },
      },
      DIAGNOSE,
      FINISH,
    ]);
    const id = await create(ctx.app, ctx.wrongRecordId);
    const waiting = await until(ctx.app, id, 'awaiting_parent');
    expect(waiting.probes).toHaveLength(2);

    const first = await ctx.app.inject({
      method: 'POST',
      url: `/api/diagnoses/${id}/probes`,
      payload: { probeId: waiting.probes[0]!.id, outcome: 'got_it' },
    });
    expect(first.json()).toEqual({ status: 'awaiting_parent' });
    // Same probe twice is rejected.
    expect(
      (await ctx.app.inject({ method: 'POST', url: `/api/diagnoses/${id}/probes`, payload: { probeId: waiting.probes[0]!.id, outcome: 'no' } })).statusCode,
    ).toBe(409);

    const second = await ctx.app.inject({
      method: 'POST',
      url: `/api/diagnoses/${id}/probes`,
      payload: { probeId: waiting.probes[1]!.id, outcome: 'partial', parentNote: '想了很久' },
    });
    expect(second.json()).toEqual({ status: 'running' });

    const done = await until(ctx.app, id, 'completed');
    expect(done.trajectory.filter((t) => t.role === 'parent_input')).toHaveLength(1);
    expect(done.trajectory.find((t) => t.role === 'parent_input')!.summary).toBe('家长回答了 2 个问题');
    // The diagnosis written after the probes is tagged as probe evidence.
    expect(ctx.db.prepare("SELECT source FROM assessment_records WHERE diagnosed_by = 'llm'").get()).toEqual({ source: 'probe' });
    await ctx.app.close();
  });

  it('rejects answers when the session is not waiting', async () => {
    const ctx = await boot([{ tool: 'get_learning_context', args: {} }, DIAGNOSE, FINISH]);
    const id = await create(ctx.app, ctx.wrongRecordId);
    await until(ctx.app, id, 'completed');
    const res = await ctx.app.inject({ method: 'POST', url: `/api/diagnoses/${id}/probes`, payload: { probeId: 'x', outcome: 'no' } });
    expect(res.statusCode).toBe(409);
    await ctx.app.close();
  });
});

describe('parent correction (PATCH)', () => {
  it('appends a parent assessment and leaves the agent row untouched', async () => {
    const ctx = await boot([DIAGNOSE, FINISH]);
    const id = await create(ctx.app, ctx.wrongRecordId);
    await until(ctx.app, id, 'completed');
    const before = ctx.db.prepare('SELECT COUNT(*) AS n FROM assessment_records').get() as { n: number };

    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/diagnoses/${id}`,
      payload: { knowledgePointId: 'math.g1.solve', errorType: 'reasoning' },
    });
    expect(res.statusCode).toBe(200);
    const detail = res.json<DiagnosisDetail>();
    expect(detail.parentCorrection).toMatchObject({ knowledgePointId: 'math.g1.solve', errorType: 'reasoning' });
    // The agent's conclusion on the session is unchanged.
    expect(detail.session).toMatchObject({ knowledgePointId: 'math.g1.add20', errorType: 'calculation' });

    const after = ctx.db.prepare('SELECT COUNT(*) AS n FROM assessment_records').get() as { n: number };
    expect(after.n).toBe(before.n + 1);
    expect(ctx.db.prepare("SELECT COUNT(*) AS n FROM assessment_records WHERE diagnosed_by = 'llm'").get()).toEqual({ n: 1 });
    expect(ctx.db.prepare('SELECT mastery_score FROM mastery_records WHERE knowledge_point_id = ?').get('math.g1.solve')).toBeDefined();
    await ctx.app.close();
  });

  it('validates the correction', async () => {
    const ctx = await boot([DIAGNOSE, FINISH]);
    const id = await create(ctx.app, ctx.wrongRecordId);
    await until(ctx.app, id, 'completed');
    const patch = (payload: unknown) => ctx.app.inject({ method: 'PATCH', url: `/api/diagnoses/${id}`, payload: payload as object });
    expect((await patch({})).statusCode).toBe(400);
    expect((await patch({ errorType: 'lazy' })).statusCode).toBe(400);
    expect((await patch({ knowledgePointId: 'chinese.g1.pinyin' })).statusCode).toBe(400);
    await ctx.app.close();
  });
});

describe('GET /api/diagnoses/:id/candidates', () => {
  it('lists leaf knowledge points for the record subject and 404s on unknown sessions', async () => {
    const ctx = await boot([{ tool: 'get_learning_context', args: {} }, DIAGNOSE, FINISH]);
    const id = await create(ctx.app, ctx.wrongRecordId);
    const res = await ctx.app.inject({ method: 'GET', url: `/api/diagnoses/${id}/candidates` });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ id: string }[]>().map((k) => k.id)).toContain('math.g1.add20');
    expect((await ctx.app.inject({ method: 'GET', url: '/api/diagnoses/nope/candidates' })).statusCode).toBe(404);
    await ctx.app.close();
  });
});

describe('variant results', () => {
  async function completedWithVariants() {
    const ctx = await boot([DIAGNOSE, { tool: 'generate_variants', args: { count: 2 } }, FINISH]);
    const id = await create(ctx.app, ctx.wrongRecordId);
    const detail = await until(ctx.app, id, 'completed');
    expect(detail.variants).toHaveLength(2);
    return { ...ctx, id, variants: detail.variants };
  }
  const post = (ctx: Awaited<ReturnType<typeof completedWithVariants>>, vid: string, outcome: string) =>
    ctx.app.inject({ method: 'POST', url: `/api/diagnoses/${ctx.id}/variants/${vid}`, payload: { outcome } });

  it('appends variant evidence and resolves the wrong record only when all are correct', async () => {
    const ctx = await completedWithVariants();
    const resolved = () =>
      (ctx.db.prepare('SELECT resolved_at FROM wrong_records WHERE id = ?').get(ctx.wrongRecordId) as { resolved_at: string | null }).resolved_at;

    const r1 = await post(ctx, ctx.variants[0]!.id, 'correct');
    expect(r1.json()).toEqual({ resolvedWrongRecord: false });
    expect(resolved()).toBeNull();
    expect(ctx.db.prepare("SELECT COUNT(*) AS n FROM assessment_records WHERE source = 'variant'").get()).toEqual({ n: 1 });
    expect((await post(ctx, ctx.variants[0]!.id, 'correct')).statusCode).toBe(409);

    const r2 = await post(ctx, ctx.variants[1]!.id, 'correct');
    expect(r2.json()).toEqual({ resolvedWrongRecord: true });
    expect(resolved()).not.toBeNull();
    // Mastery is recomputed from the new evidence.
    expect(ctx.db.prepare("SELECT evidence_count FROM mastery_records WHERE knowledge_point_id = 'math.g1.add20'").get()).toEqual({ evidence_count: 3 });
    await ctx.app.close();
  });

  it('keeps the record open when a variant is wrong', async () => {
    const ctx = await completedWithVariants();
    await post(ctx, ctx.variants[0]!.id, 'correct');
    const r = await post(ctx, ctx.variants[1]!.id, 'wrong');
    expect(r.json()).toEqual({ resolvedWrongRecord: false });
    expect(
      (ctx.db.prepare('SELECT resolved_at FROM wrong_records WHERE id = ?').get(ctx.wrongRecordId) as { resolved_at: string | null }).resolved_at,
    ).toBeNull();
    expect((await post(ctx, 'nope', 'correct')).statusCode).toBe(404);
    expect((await post(ctx, ctx.variants[0]!.id, 'maybe')).statusCode).toBe(400);
    await ctx.app.close();
  });
});

describe('POST /api/llm/generate-similar', () => {
  it('validates input and 404s on an unknown record', async () => {
    const ctx = await boot([]);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/llm/generate-similar', payload: {} })).statusCode).toBe(400);
    expect(
      (await ctx.app.inject({ method: 'POST', url: '/api/llm/generate-similar', payload: { wrongRecordId: 'nope' } })).statusCode,
    ).toBe(404);
    await ctx.app.close();
  });
});
