import { rmSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { openInMemory } from '../db/connection.js';
import { saveImage } from '../images/store.js';
import { MAX_AGENT_TURNS, runDiagnosis } from './loop.js';
import { appendStep, listSteps } from './steps.js';
import {
  CHILD_NAME,
  newSession,
  ScriptedProvider,
  seedWrongRecord,
  type ScriptedTurn,
} from './scripted-provider.js';

afterAll(() => {
  rmSync('.test-images', { recursive: true, force: true });
});

const GOOD_DIAGNOSIS: ScriptedTurn = {
  tool: 'record_diagnosis',
  args: {
    knowledgePointId: 'math.g1.add20',
    errorType: 'calculation',
    confidence: 0.4,
    evidence: '只有一次错误，可能是进位失误',
  },
};
const FINISH: ScriptedTurn = {
  tool: 'finish',
  args: { summary: '这次更像是进位时的粗心，建议再做两道同类题确认。' },
};

function setup(script: ScriptedTurn[], seed: Parameters<typeof seedWrongRecord>[1] = {}) {
  const db = openInMemory();
  const { studentId, wrongRecordId } = seedWrongRecord(db, seed);
  const sessionId = newSession(db, studentId, wrongRecordId);
  const provider = new ScriptedProvider(script);
  return { db, studentId, wrongRecordId, sessionId, provider };
}

const session = (db: ReturnType<typeof openInMemory>, id: string) =>
  db.prepare('SELECT * FROM diagnosis_sessions WHERE id = ?').get(id) as Record<string, unknown>;

describe('runDiagnosis', () => {
  it('runs context → diagnosis → finish and writes the assessment', async () => {
    const { db, sessionId, provider } = setup([
      { tool: 'get_learning_context', args: {} },
      GOOD_DIAGNOSIS,
      FINISH,
    ]);
    await runDiagnosis({ db, provider }, sessionId);

    const s = session(db, sessionId);
    expect(s.status).toBe('completed');
    expect(s.knowledge_point_id).toBe('math.g1.add20');
    expect(s.error_type).toBe('calculation');
    expect(s.parent_summary).toContain('粗心');
    expect(s.completed_at).not.toBeNull();

    const assessment = db
      .prepare("SELECT diagnosed_by, source, is_correct FROM assessment_records WHERE knowledge_point_id = 'math.g1.add20'")
      .get() as { diagnosed_by: string; source: string; is_correct: number };
    expect(assessment).toEqual({ diagnosed_by: 'llm', source: 'homework', is_correct: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM mastery_records').get()).toEqual({ n: 1 });

    expect(listSteps(db, sessionId).map((x) => x.role)).toEqual([
      'assistant', 'tool', 'assistant', 'tool', 'assistant', 'tool',
    ]);
  });

  it('replays earlier steps to the model with matching tool_call ids', async () => {
    const { db, sessionId, provider } = setup([
      { tool: 'get_learning_context', args: {} },
      GOOD_DIAGNOSIS,
      FINISH,
    ]);
    await runDiagnosis({ db, provider }, sessionId);

    const second = provider.calls[1]!.messages;
    expect(second.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
    const assistant = second[2]!;
    const tool = second[3]!;
    expect(assistant.role === 'assistant' && assistant.tool_calls?.[0]?.id).toBe(
      tool.role === 'tool' && tool.tool_call_id,
    );
  });

  it('never sends the child name to the model', async () => {
    const { db, sessionId, provider } = setup([
      { tool: 'get_learning_context', args: {} },
      GOOD_DIAGNOSIS,
      FINISH,
    ]);
    await runDiagnosis({ db, provider }, sessionId);
    expect(JSON.stringify(provider.calls)).not.toContain(CHILD_NAME);
  });

  it('suspends on ask_parent and resumes from stored steps', async () => {
    const { db, sessionId, provider } = setup([
      { tool: 'get_learning_context', args: {} },
      {
        tool: 'ask_parent',
        args: { questions: [{ question: '8加2等于几？', purpose: '看凑十是否熟练' }] },
      },
    ]);
    await runDiagnosis({ db, provider }, sessionId);
    expect(session(db, sessionId).status).toBe('awaiting_parent');
    expect(db.prepare('SELECT COUNT(*) AS n FROM diagnosis_probes').get()).toEqual({ n: 1 });
    // The pending ask_parent call has no tool step yet.
    expect(listSteps(db, sessionId).at(-1)!.role).toBe('assistant');

    // A fresh provider and loop: nothing but the db carries over.
    appendStep(db, sessionId, 'parent_input', {
      toolCallId: 'call_2',
      answers: [{ probeId: 'p', question: '8加2等于几？', outcome: 'got_it', parentNote: null }],
    });
    db.prepare("UPDATE diagnosis_sessions SET status = 'running' WHERE id = ?").run(sessionId);
    const resumed = new ScriptedProvider([GOOD_DIAGNOSIS, FINISH]);
    await runDiagnosis({ db, provider: resumed }, sessionId);

    expect(session(db, sessionId).status).toBe('completed');
    const replay = resumed.calls[0]!.messages;
    const last = replay.at(-1)!;
    expect(last.role).toBe('tool');
    expect(last.role === 'tool' && last.tool_call_id).toBe('call_2');
    expect(last.content).toContain('答对了');
  });

  it('feeds invalid arguments back as a tool error and lets the agent retry', async () => {
    const { db, sessionId, provider } = setup([
      { tool: 'record_diagnosis', args: { ...(GOOD_DIAGNOSIS as { args: object }).args, confidence: 5 } },
      { tool: 'record_diagnosis', rawArguments: '{not json' },
      { tool: 'no_such_tool', args: {} },
      { tool: 'record_diagnosis', args: { ...(GOOD_DIAGNOSIS as { args: object }).args, knowledgePointId: 'math.g9.nope' } },
      GOOD_DIAGNOSIS,
      FINISH,
    ]);
    await runDiagnosis({ db, provider }, sessionId);

    expect(session(db, sessionId).status).toBe('completed');
    const toolSteps = listSteps(db, sessionId)
      .filter((s) => s.role === 'tool')
      .map((s) => (JSON.parse(s.payload) as { content: string }).content);
    expect(toolSteps[0]).toContain('参数无效');
    expect(toolSteps[1]).toContain('合法的 JSON');
    expect(toolSteps[2]).toContain('未知工具');
    expect(toolSteps[3]).toContain('不在候选列表');
    // Retries count as turns, but only the valid diagnosis wrote evidence.
    expect(db.prepare('SELECT COUNT(*) AS n FROM assessment_records WHERE diagnosed_by = ?').get('llm')).toEqual({ n: 1 });
  });

  it('nudges when the model answers in plain text', async () => {
    const { db, sessionId, provider } = setup([
      { content: '我觉得是粗心。' },
      GOOD_DIAGNOSIS,
      FINISH,
    ]);
    await runDiagnosis({ db, provider }, sessionId);
    expect(session(db, sessionId).status).toBe('completed');
    expect(listSteps(db, sessionId).map((s) => s.role).slice(0, 3)).toEqual(['assistant', 'nudge', 'assistant']);
  });

  it(`fails after ${MAX_AGENT_TURNS} turns without finishing`, async () => {
    const { db, sessionId, provider } = setup(
      Array.from({ length: 20 }, () => ({ tool: 'get_learning_context', args: {} })),
    );
    await runDiagnosis({ db, provider }, sessionId);

    const s = session(db, sessionId);
    expect(s.status).toBe('failed');
    expect(s.error_message).toContain('超过');
    expect(provider.calls).toHaveLength(MAX_AGENT_TURNS);
  });

  it('refuses to finish before a diagnosis is recorded', async () => {
    const { db, sessionId, provider } = setup([FINISH, GOOD_DIAGNOSIS, FINISH]);
    await runDiagnosis({ db, provider }, sessionId);
    expect(session(db, sessionId).status).toBe('completed');
    const first = JSON.parse(listSteps(db, sessionId)[1]!.payload) as { content: string };
    expect(first.content).toContain('record_diagnosis');
  });

  it('marks the session failed with a parent-facing message when the provider throws', async () => {
    const { db, sessionId } = setup([]);
    const provider = new ScriptedProvider([{ error: new Error('LLM_NOT_CONFIGURED: set ARK_API_KEY') }]);
    await runDiagnosis({ db, provider }, sessionId);

    const s = session(db, sessionId);
    expect(s.status).toBe('failed');
    expect(s.error_message).toContain('LLM 未配置');
  });

  it('attaches the stored question photo to the first user message', async () => {
    const db = openInMemory();
    const { id: imageId } = saveImage(db, Buffer.from('fake-png-bytes'), 'image/png');
    const { studentId, wrongRecordId } = seedWrongRecord(db, { imageId });
    const sessionId = newSession(db, studentId, wrongRecordId);
    const provider = new ScriptedProvider([GOOD_DIAGNOSIS, FINISH]);
    await runDiagnosis({ db, provider }, sessionId);

    const user = provider.calls[0]!.messages[1]!;
    expect(Array.isArray(user.content)).toBe(true);
    const parts = user.content as Array<{ type: string }>;
    expect(parts.map((p) => p.type)).toEqual(['text', 'image_url']);
  });
});
