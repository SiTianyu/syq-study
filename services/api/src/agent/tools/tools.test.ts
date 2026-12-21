import { describe, expect, it } from 'vitest';
import type { WrongRecord } from '@syq/shared';
import { appendAssessment } from '../../db/assessments.js';
import { openInMemory, type DB } from '../../db/connection.js';
import { toWrongRecord, type WrongRow } from '../../db/wrong-records.js';
import { newSession, ScriptedProvider, seedWrongRecord } from '../scripted-provider.js';
import type { ToolContext, ToolOutcome } from '../types.js';
import { checkAnswer } from './check-answer.js';
import { toolRegistry } from './index.js';

function ctxFor(
  db: DB,
  seed: Parameters<typeof seedWrongRecord>[1] = {},
  provider = new ScriptedProvider([]),
): ToolContext & { sessionId: string } {
  const { studentId, wrongRecordId } = seedWrongRecord(db, seed);
  const sessionId = newSession(db, studentId, wrongRecordId);
  const wrongRecord: WrongRecord = toWrongRecord(
    db.prepare('SELECT * FROM wrong_records WHERE id = ?').get(wrongRecordId) as WrongRow,
  );
  return {
    db,
    provider,
    session: { id: sessionId, studentId, wrongRecordId },
    student: { grade: seed.grade ?? 1, term: 'first' },
    wrongRecord,
    sessionId,
  };
}

function call(ctx: ToolContext, name: string, args: unknown): Promise<ToolOutcome> {
  return toolRegistry.get(name)!.invoke(ctx, args);
}

const text = (o: ToolOutcome): string => ('content' in o ? o.content : '');

describe('checkAnswer', () => {
  it('judges arithmetic by computing it', () => {
    expect(checkAnswer({ subject: 'math', prompt: '8+5=□', answer: '13' })).toEqual({ verdict: 'correct', expected: '13' });
    expect(checkAnswer({ subject: 'math', prompt: '8+5=□', answer: '12' })).toEqual({ verdict: 'incorrect', expected: '13' });
    expect(checkAnswer({ subject: 'math', prompt: '17÷5=□……□', answer: '3余2' })).toEqual({ verdict: 'correct', expected: '3……2' });
    expect(checkAnswer({ subject: 'math', prompt: '17÷5=□……□', answer: '3……3' })).toEqual({ verdict: 'incorrect', expected: '3……2' });
  });

  it('is undetermined for math it cannot parse and has no reference for', () => {
    expect(checkAnswer({ subject: 'math', prompt: '6+7○14', answer: '<' }).verdict).toBe('undetermined');
  });

  it('falls back to the reference answer for unparseable math', () => {
    expect(checkAnswer({ subject: 'math', prompt: '小明有3个苹果…', answer: '5个', expected: '5个' }).verdict).toBe('correct');
  });

  it('ignores whitespace and punctuation in chinese answers', () => {
    expect(checkAnswer({ subject: 'chinese', prompt: '春', answer: ' 春 天。', expected: '春天' }).verdict).toBe('correct');
    expect(checkAnswer({ subject: 'chinese', prompt: '春', answer: '春风', expected: '春天' }).verdict).toBe('incorrect');
  });

  it('compares pinyin across numeric and marked tones', () => {
    expect(checkAnswer({ subject: 'chinese', prompt: '春的拼音', answer: 'chun1', expected: 'chūn' }).verdict).toBe('correct');
    expect(checkAnswer({ subject: 'chinese', prompt: '春的拼音', answer: 'chun2', expected: 'chūn' }).verdict).toBe('incorrect');
  });

  it('never guesses without a reference', () => {
    expect(checkAnswer({ subject: 'chinese', prompt: '造句', answer: '我爱春天' }).verdict).toBe('undetermined');
  });
});

describe('check_answer tool', () => {
  it('uses the wrong record by default', async () => {
    const ctx = ctxFor(openInMemory());
    expect(JSON.parse(text(await call(ctx, 'check_answer', { answer: '12' })))).toEqual({ verdict: 'incorrect', expected: '13' });
  });

  it('does not judge a different prompt against the record reference answer', async () => {
    const ctx = ctxFor(openInMemory(), { subject: 'chinese', prompt: '春', expectedAnswer: '春天' });
    const out = JSON.parse(text(await call(ctx, 'check_answer', { answer: '春天', prompt: '夏' }))) as { verdict: string };
    expect(out.verdict).toBe('undetermined');
  });
});

describe('get_learning_context', () => {
  it('returns the record, leaf candidates only, and prior evidence + mastery', async () => {
    const db = openInMemory();
    const ctx = ctxFor(db);
    appendAssessment(db, {
      studentId: ctx.session.studentId,
      knowledgePointId: 'math.g1.add20',
      subject: 'math',
      source: 'practice',
      questionType: 'oral-calc',
      prompt: '9+4=□',
      givenAnswer: '13',
      expectedAnswer: '13',
      isCorrect: true,
      diagnosedBy: 'rule',
    });
    const out = JSON.parse(text(await call(ctx, 'get_learning_context', {}))) as {
      wrongRecord: { prompt: string; hasImage: boolean };
      candidateKnowledgePoints: Array<{
        id: string;
        mastery: { evidenceCount: number } | null;
        recentEvidence: Array<{ prompt: string }>;
      }>;
    };
    expect(out.wrongRecord).toMatchObject({ prompt: '8+5=□', hasImage: false });
    const ids = out.candidateKnowledgePoints.map((c) => c.id);
    expect(ids).toContain('math.g1.add20');
    expect(ids).not.toContain('math.g1');
    expect(ids).not.toContain('math');
    expect(ids.every((id) => id.startsWith('math.g1.'))).toBe(true);
    const add20 = out.candidateKnowledgePoints.find((c) => c.id === 'math.g1.add20')!;
    expect(add20.mastery?.evidenceCount).toBe(1);
    expect(add20.recentEvidence[0]!.prompt).toBe('9+4=□');
    expect(out.candidateKnowledgePoints.find((c) => c.id === 'math.g1.shapes')!.mastery).toBeNull();
  });
});

describe('ask_parent', () => {
  it('writes probes and suspends; refuses a second batch while unanswered', async () => {
    const db = openInMemory();
    const ctx = ctxFor(db);
    const args = { questions: [{ question: '8加2等于几？', purpose: '看凑十' }] };
    expect(await call(ctx, 'ask_parent', args)).toEqual({ type: 'suspend' });
    const rows = db.prepare('SELECT question, purpose, outcome FROM diagnosis_probes').all();
    expect(rows).toEqual([{ question: '8加2等于几？', purpose: '看凑十', outcome: null }]);
    expect((await call(ctx, 'ask_parent', args)).type).toBe('error');
  });

  it('allows 1-2 questions only', async () => {
    const ctx = ctxFor(openInMemory());
    const q = { question: 'q', purpose: 'p' };
    expect((await call(ctx, 'ask_parent', { questions: [] })).type).toBe('error');
    expect((await call(ctx, 'ask_parent', { questions: [q, q, q] })).type).toBe('error');
  });
});

describe('generate_variants', () => {
  it('drops math variants whose answer the program disagrees with, and persists the rest', async () => {
    const db = openInMemory();
    const provider = new ScriptedProvider([], {
      questions: [
        { questionType: 'oral-calc', prompt: '7+6=□', expectedAnswer: '13', difficulty: 2 },
        { questionType: 'oral-calc', prompt: '9+4=□', expectedAnswer: '14', difficulty: 2 },
        { questionType: 'word-problem', prompt: '小红有3个苹果，又买了2个，一共几个？', expectedAnswer: '5', difficulty: 1 },
      ],
    });
    const ctx = ctxFor(db, {}, provider);
    const out = JSON.parse(text(await call(ctx, 'generate_variants', { count: 3 }))) as {
      saved: number;
      droppedByVerification: number;
    };
    expect(out).toEqual({ saved: 2, droppedByVerification: 1 });
    const rows = db.prepare('SELECT prompt FROM variant_exercises ORDER BY prompt').all();
    expect(rows).toHaveLength(2);
    expect((await call(ctx, 'generate_variants', {})).type).toBe('error');
  });

  it('drops a word problem whose equation disagrees with its answer, keeps one it cannot read', async () => {
    const provider = new ScriptedProvider([], {
      questions: [
        { questionType: 'thinking', prompt: '路长20米，每隔5米种一棵，两端都种，共几棵？', expectedAnswer: '5', equation: '20÷5+1=□', difficulty: 2 },
        { questionType: 'thinking', prompt: '路长30米，每隔5米种一棵，两端都种，共几棵？', expectedAnswer: '6', equation: '30÷5+1=□', difficulty: 2 },
        { questionType: 'thinking', prompt: '路长40米，每隔5米种一棵，两端都种，共几棵？', expectedAnswer: '9', equation: '路长÷间隔+1', difficulty: 2 },
      ],
    });
    const ctx = ctxFor(openInMemory(), { grade: 3 }, provider);
    const out = JSON.parse(text(await call(ctx, 'generate_variants', { count: 3 }))) as { saved: number; droppedByVerification: number };
    expect(out).toEqual({ saved: 2, droppedByVerification: 1 });
  });

  it('errors when every variant fails verification', async () => {
    const provider = new ScriptedProvider([], {
      questions: [{ questionType: 'oral-calc', prompt: '7+6=□', expectedAnswer: '99', difficulty: 2 }],
    });
    const ctx = ctxFor(openInMemory(), {}, provider);
    expect((await call(ctx, 'generate_variants', { count: 1 })).type).toBe('error');
  });

  it('does not run the arithmetic check on chinese', async () => {
    const provider = new ScriptedProvider([], {
      questions: [{ questionType: 'word-formation', prompt: '夏', expectedAnswer: '夏天', difficulty: 1 }],
    });
    const db = openInMemory();
    const ctx = ctxFor(db, { subject: 'chinese', prompt: '春', expectedAnswer: '春天', questionType: 'word-formation' }, provider);
    expect(JSON.parse(text(await call(ctx, 'generate_variants', { count: 1 })))).toMatchObject({ saved: 1 });
  });
});

describe('record_diagnosis', () => {
  const good = { knowledgePointId: 'math.g1.add20', errorType: 'calculation', confidence: 0.5, evidence: '进位失误' };

  it('rejects a knowledge point outside the candidate list, naming the options', async () => {
    const ctx = ctxFor(openInMemory());
    const out = await call(ctx, 'record_diagnosis', { ...good, knowledgePointId: 'chinese.g1.pinyin' });
    expect(out.type).toBe('error');
    expect(text(out)).toContain('math.g1.add20');
  });

  it('rejects an unknown error type', async () => {
    const ctx = ctxFor(openInMemory());
    const out = await call(ctx, 'record_diagnosis', { ...good, errorType: 'lazy' });
    expect(out.type).toBe('error');
    expect(text(out)).toContain('calculation');
  });

  it('writes the session and an llm assessment, uses source probe after parent answers, and only once', async () => {
    const db = openInMemory();
    const ctx = ctxFor(db);
    db.prepare("INSERT INTO diagnosis_probes (id, session_id, question, purpose, outcome) VALUES ('p', ?, 'q', 'p', 'got_it')").run(ctx.sessionId);
    expect((await call(ctx, 'record_diagnosis', good)).type).toBe('ok');

    expect(db.prepare('SELECT knowledge_point_id, error_type, confidence FROM diagnosis_sessions WHERE id = ?').get(ctx.sessionId)).toEqual({
      knowledge_point_id: 'math.g1.add20',
      error_type: 'calculation',
      confidence: 0.5,
    });
    expect(db.prepare("SELECT source, diagnosed_by, error_type, evidence FROM assessment_records WHERE diagnosed_by = 'llm'").get()).toEqual({
      source: 'probe',
      diagnosed_by: 'llm',
      error_type: 'calculation',
      evidence: '进位失误',
    });
    expect((await call(ctx, 'record_diagnosis', good)).type).toBe('error');
    expect(db.prepare("SELECT COUNT(*) AS n FROM assessment_records WHERE diagnosed_by = 'llm'").get()).toEqual({ n: 1 });
  });
});

describe('finish', () => {
  it('requires a recorded diagnosis, then completes the session', async () => {
    const db = openInMemory();
    const ctx = ctxFor(db);
    const args = { summary: '更像是粗心，建议再练两道同类题。' };
    expect((await call(ctx, 'finish', args)).type).toBe('error');
    await call(ctx, 'record_diagnosis', { knowledgePointId: 'math.g1.add20', errorType: 'unknown', confidence: 0.2, evidence: 'x' });
    expect((await call(ctx, 'finish', args)).type).toBe('done');
    expect(db.prepare('SELECT status, parent_summary FROM diagnosis_sessions WHERE id = ?').get(ctx.sessionId)).toEqual({
      status: 'completed',
      parent_summary: args.summary,
    });
  });
});
