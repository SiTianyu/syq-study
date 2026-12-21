import { describe, expect, it } from 'vitest';
import {
  applyDiagnosisOverrides,
  computeMastery,
  evidenceScore,
  evidenceWeight,
  masteryLevel,
  timeDecay,
  type Evidence,
} from './mastery.js';

const NOW = new Date('2026-06-30T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

let seq = 0;
function ev(over: Partial<Evidence> = {}): Evidence {
  seq += 1;
  return {
    id: `e${seq}`,
    wrongRecordId: null,
    prompt: 'p',
    isCorrect: true,
    independent: true,
    hintCount: 0,
    difficulty: 2,
    source: 'practice',
    diagnosedBy: 'rule',
    createdAt: daysAgo(0),
    ...over,
  };
}

describe('evidenceScore', () => {
  it.each([
    ['correct, no hints', { isCorrect: true, hintCount: 0 }, 100],
    ['correct with hints', { isCorrect: true, hintCount: 2 }, 50],
    ['wrong', { isCorrect: false, hintCount: 0 }, 0],
    ['wrong with hints', { isCorrect: false, hintCount: 3 }, 0],
  ])('%s', (_n, e, expected) => {
    expect(evidenceScore(e)).toBe(expected);
  });
});

describe('timeDecay', () => {
  it.each([
    [0, 1],
    [14, 0.5],
    [28, 0.25],
  ])('%i days old → %f', (days, expected) => {
    expect(timeDecay(daysAgo(days), NOW)).toBeCloseTo(expected, 10);
  });

  it('future timestamps do not boost weight above 1', () => {
    expect(timeDecay(daysAgo(-3), NOW)).toBe(1);
  });

  it('reads sqlite UTC timestamps without a zone', () => {
    expect(timeDecay('2026-06-16 12:00:00', NOW)).toBeCloseTo(0.5, 10);
  });
});

describe('evidenceWeight', () => {
  it.each([
    ['difficulty 1', { difficulty: 1 as const }, 0.8],
    ['difficulty 2', { difficulty: 2 as const }, 1],
    ['difficulty 3', { difficulty: 3 as const }, 1.2],
    ['not independent', { independent: false }, 0.6],
    ['variant source', { source: 'variant' as const }, 1.2],
    ['hard + assisted + variant', { difficulty: 3 as const, independent: false, source: 'variant' as const }, 1.2 * 0.6 * 1.2],
  ])('%s', (_n, over, expected) => {
    expect(evidenceWeight(ev(over), NOW)).toBeCloseTo(expected, 10);
  });
});

describe('applyDiagnosisOverrides', () => {
  it('parent row replaces the rule/llm row for the same wrong_record_id + prompt', () => {
    const llm = ev({ wrongRecordId: 'w1', prompt: 'a', isCorrect: false, diagnosedBy: 'llm' });
    const parent = ev({ wrongRecordId: 'w1', prompt: 'a', isCorrect: true, diagnosedBy: 'parent' });
    expect(applyDiagnosisOverrides([llm, parent])).toEqual([parent]);
  });

  it.each([
    ['different prompt', { wrongRecordId: 'w1', prompt: 'b' }],
    ['different wrong record', { wrongRecordId: 'w2', prompt: 'a' }],
    ['no wrong record', { wrongRecordId: null, prompt: 'a' }],
  ])('keeps the original when %s', (_n, over) => {
    const original = ev({ ...over, diagnosedBy: 'rule' });
    const parent = ev({ wrongRecordId: 'w1', prompt: 'a', diagnosedBy: 'parent' });
    expect(applyDiagnosisOverrides([original, parent])).toHaveLength(2);
  });

  it('llm row replaces the capture-time rule row, and parent replaces llm', () => {
    const rule = ev({ wrongRecordId: 'w1', prompt: 'a', diagnosedBy: 'rule' });
    const llm = ev({ wrongRecordId: 'w1', prompt: 'a', diagnosedBy: 'llm' });
    const parent = ev({ wrongRecordId: 'w1', prompt: 'a', diagnosedBy: 'parent' });
    expect(applyDiagnosisOverrides([rule, llm])).toEqual([llm]);
    expect(applyDiagnosisOverrides([rule, llm, parent])).toEqual([parent]);
  });

  it('parent rows without a wrong record never suppress anything', () => {
    const a = ev({ wrongRecordId: null, diagnosedBy: 'parent' });
    const b = ev({ wrongRecordId: null, diagnosedBy: 'rule' });
    expect(applyDiagnosisOverrides([a, b])).toHaveLength(2);
  });
});

describe('computeMastery', () => {
  it('no evidence → zeros', () => {
    expect(computeMastery([], NOW)).toEqual({ score: 0, confidence: 0, evidenceCount: 0, lastAssessmentId: null });
  });

  it.each([
    ['all correct', [ev(), ev()], 100],
    ['all wrong', [ev({ isCorrect: false }), ev({ isCorrect: false })], 0],
    ['one right one wrong, equal weight', [ev(), ev({ isCorrect: false })], 50],
    ['correct with a hint', [ev({ hintCount: 1 })], 50],
    // weights 1.2 (hard, right) vs 0.8 (easy, wrong) → 120/200
    [
      'difficulty weighting',
      [ev({ difficulty: 3 }), ev({ difficulty: 1, isCorrect: false })],
      60,
    ],
    // weights 1 (right) vs 0.6 (assisted, wrong) → 100/1.6
    [
      'assisted evidence counts less',
      [ev(), ev({ independent: false, isCorrect: false })],
      62.5,
    ],
    // weights 1.2 (variant, right) vs 1 (wrong) → 120/220
    [
      'variant evidence counts more',
      [ev({ source: 'variant' }), ev({ isCorrect: false })],
      54.5,
    ],
    // weights 1 (today, wrong) vs 0.5 (14d ago, right) → 50/150
    [
      'old success decays against a fresh miss',
      [ev({ isCorrect: false }), ev({ createdAt: daysAgo(14) })],
      33.3,
    ],
  ])('%s', (_n, rows, expected) => {
    expect(computeMastery(rows, NOW).score).toBeCloseTo(expected, 1);
  });

  it('parent correction flips an LLM miss without deleting it from the inputs', () => {
    const llm = ev({ wrongRecordId: 'w1', prompt: 'a', isCorrect: false, diagnosedBy: 'llm' });
    const parent = ev({ wrongRecordId: 'w1', prompt: 'a', isCorrect: true, diagnosedBy: 'parent' });
    expect(computeMastery([llm], NOW).score).toBe(0);
    const result = computeMastery([llm, parent], NOW);
    expect(result.score).toBe(100);
    expect(result.evidenceCount).toBe(1);
  });

  it('only the latest 20 rows count', () => {
    const old = Array.from({ length: 10 }, (_, i) => ev({ isCorrect: false, createdAt: daysAgo(2 + i * 0.01) }));
    const fresh = Array.from({ length: 20 }, (_, i) => ev({ createdAt: daysAgo(i * 0.001) }));
    const result = computeMastery([...old, ...fresh], NOW);
    expect(result.evidenceCount).toBe(20);
    expect(result.score).toBe(100);
  });

  it('lastAssessmentId is the newest effective row', () => {
    const older = ev({ createdAt: daysAgo(3) });
    const newer = ev({ createdAt: daysAgo(1) });
    expect(computeMastery([newer, older], NOW).lastAssessmentId).toBe(newer.id);
  });

  it.each([
    [0, 0],
    [1, 0.125],
    [4, 0.5],
    [8, 1],
    [12, 1],
  ])('%i rows → confidence %f', (n, expected) => {
    const rows = Array.from({ length: n }, () => ev());
    expect(computeMastery(rows, NOW).confidence).toBeCloseTo(expected, 10);
  });
});

describe('masteryLevel', () => {
  it.each([
    [100, 'green'],
    [80, 'green'],
    [79.9, 'amber'],
    [60, 'amber'],
    [59.9, 'red'],
    [0, 'red'],
  ])('%f → %s', (score, level) => {
    expect(masteryLevel(score)).toBe(level);
  });
});
