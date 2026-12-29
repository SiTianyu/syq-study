import { describe, expect, it } from 'vitest';
import { DRILL_ROUND_SIZE, placeRetry, type DrillQuestion } from '@syq/shared';
import { checkArithmetic } from '../arithmetic.js';
import { composeRound, type LevelledFact } from './compose-round.js';
import { classifyError } from './error-type.js';
import type { FactSpec, Random } from './fact.js';
import { buildQuestion } from './generators.js';
import { DRILL_LEVELS, findLevel } from './levels.js';
import {
  correctNeededToPass,
  isPassed,
  recommendedLevelId,
  starsFor,
  unlockedLevelIds,
  weakFactKeys,
  type PlayedRound,
} from './progress.js';
import { rhyme } from './times-table.js';

/** Small LCG so failures reproduce. */
function seeded(seed: number): Random {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

const level = (id: string) => findLevel(id)!;

/** Every equation in a question or its steps must hold according to the shared verifier. */
function expectVerified(q: DrillQuestion): void {
  expect(checkArithmetic(q.prompt, String(q.answer)), q.prompt).toMatchObject({ correct: true });
  for (const { equation } of q.steps) {
    if (!equation.startsWith('□=')) expect(checkArithmetic(equation), equation).toMatchObject({ correct: true });
  }
}

const allSpecs: FactSpec[] = DRILL_LEVELS.flatMap((l) => [...l.pool.flat(), l.lesson.example, l.lesson.practice]);

describe('generators', () => {
  it('answers every fact of every level correctly, in every wording', () => {
    for (const spec of allSpecs) {
      for (const random of [() => 0, () => 0.99, seeded(7)]) {
        const q = buildQuestion(spec, 'L', 'q1', random);
        expectVerified(q);
        expect(Number.isInteger(q.answer) && q.answer > 0, q.prompt).toBe(true);
        expect(q.hint).not.toBe('');
      }
    }
  });

  it('keeps the levels inside their number ranges', () => {
    for (const l of DRILL_LEVELS) {
      for (const spec of l.pool.flat()) {
        const [a, b] = spec.factKey.split(/[x/]/).map(Number) as [number, number];
        if (spec.skill === 'times-table') expect(a >= 2 && b <= 9, spec.factKey).toBe(true);
        if (spec.skill === 'table-division') expect(a <= 81 && b >= 2 && b <= 9, spec.factKey).toBe(true);
        if (spec.skill === 'round-product') expect(Math.max(a, b) <= 400, spec.factKey).toBe(true);
        if (spec.skill === 'split-multiply') expect(a <= 5 && b >= 11 && b <= 89, spec.factKey).toBe(true);
      }
    }
  });

  it('splits into parts that add up to the answer', () => {
    const q = buildQuestion({ skill: 'split-multiply', factKey: '4x26', form: 'result' }, 'L4-2', 'q', () => 0);
    expect(q.prompt).toBe('26×4=□');
    expect(q.steps.map((s) => s.equation)).toEqual(['20×4=80', '6×4=24', '80+24=104']);
  });

  it('never carries in L4-1 and always carries in L4-2', () => {
    for (const [id, carries] of [['L4-1', false], ['L4-2', true]] as const) {
      for (const { factKey } of level(id).pool.flat()) {
        const [by, whole] = factKey.split('x').map(Number) as [number, number];
        expect((whole % 10) * by >= 10, factKey).toBe(carries);
      }
    }
  });

  it('writes 口诀', () => {
    expect([rhyme(3, 2), rhyme(5, 2), rhyme(2, 9), rhyme(4, 5), rhyme(8, 6)]).toEqual([
      '二三得六',
      '二五一十',
      '二九十八',
      '四五二十',
      '六八四十八',
    ]);
  });
});

describe('composeRound', () => {
  it('fills every level with 10 distinct verified questions', () => {
    for (const l of DRILL_LEVELS) {
      for (let seed = 1; seed <= 20; seed++) {
        const round = composeRound({ level: l, due: [], weak: [] }, seeded(seed * 31));
        expect(round).toHaveLength(DRILL_ROUND_SIZE);
        expect(new Set(round.map((q) => q.prompt)).size, l.id).toBe(DRILL_ROUND_SIZE);
        expect(round.map((q) => q.id)).toEqual(Array.from({ length: 10 }, (_, i) => `q${i + 1}`));
        round.forEach((q) => {
          expectVerified(q);
          expectVerified(q.similar);
          expect(q.similar.factKey).toBe(q.factKey);
        });
      }
    }
  });

  it('includes due and weak facts from earlier levels, even an odd number in a paired level', () => {
    const due: LevelledFact[] = [{ skill: 'split-multiply', factKey: '4x26', form: 'result', levelId: 'L4-2' }];
    const weak: LevelledFact[] = [
      { skill: 'round-product', factKey: '4x25', form: 'result', levelId: 'L3-2' },
      { skill: 'round-product', factKey: '4x50', form: 'result', levelId: 'L3-1' },
    ];
    const round = composeRound({ level: level('L2-4'), due, weak }, seeded(3));
    expect(round).toHaveLength(10);
    expect(round.filter((q) => q.levelId === 'L2-4')).toHaveLength(7);
    expect(round.map((q) => q.factKey)).toEqual(expect.arrayContaining(['4x26', '4x25', '4x50']));
  });

  it('still returns 10 with a random source that never varies', () => {
    expect(composeRound({ level: level('L3-2'), due: [], weak: [] }, () => 0)).toHaveLength(10);
  });
});

describe('placeRetry', () => {
  const round = composeRound({ level: level('L1-1'), due: [], weak: [] }, seeded(5));
  const ids = (queue: DrillQuestion[]) => queue.map((q) => q.id);

  it('asks the similar question two places later and keeps the length', () => {
    expect(ids(placeRetry(round, 0))).toEqual(['q1', 'q2', 'q1r', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10']);
  });

  it('moves one further when that slot is already a retry, and gives up at the end', () => {
    const twice = placeRetry(placeRetry(round, 0), 0);
    expect(ids(twice).slice(2, 4)).toEqual(['q1r', 'q1r']);
    expect(ids(placeRetry(round, 8))).toEqual(ids(round));
  });
});

describe('unlocking', () => {
  const played = (levelId: string, ...scores: number[]): PlayedRound[] =>
    scores.map((independent) => ({ levelId, independent, countsForUnlock: true }));

  it('passes on a single perfect round', () => {
    expect(isPassed('L1-1', played('L1-1', 10))).toBe(true);
    expect(isPassed('L1-1', played('L1-1', 9))).toBe(false);
  });

  it('otherwise needs 18 of 20 over two consecutive rounds', () => {
    expect(isPassed('L1-1', played('L1-1', 9, 8))).toBe(false);
    expect(isPassed('L1-1', played('L1-1', 9, 9))).toBe(true);
    expect(isPassed('L1-1', played('L1-1', 9, 6, 9))).toBe(false);
  });

  it('stays passed after a later weak round', () => {
    expect(isPassed('L1-1', played('L1-1', 9, 9, 2))).toBe(true);
  });

  it('opens levels in order and ignores rounds that do not count', () => {
    const rounds = [...played('L1-2', 10, 10), ...played('L1-1', 9, 9)];
    expect([...unlockedLevelIds(DRILL_LEVELS, rounds)]).toEqual(['L1-1', 'L1-2', 'L1-3']);
    const early = played('L1-1', 10, 10).map((r) => ({ ...r, countsForUnlock: false }));
    expect(recommendedLevelId(DRILL_LEVELS, early)).toBe('L1-1');
  });

  it('says how many the next round needs, from the latest counting round', () => {
    expect(correctNeededToPass('L1-1', [])).toBe(10);
    expect(correctNeededToPass('L1-1', played('L1-1', 6, 9))).toBe(9);
    expect(correctNeededToPass('L1-1', played('L1-1', 9, 6))).toBe(10);
    const practice = { levelId: 'L1-1', independent: 9, countsForUnlock: false };
    expect(correctNeededToPass('L1-1', [...played('L1-1', 6), practice])).toBe(10);
  });

  it('gives stars by score', () => {
    expect([starsFor(0), starsFor(8), starsFor(9), starsFor(10)]).toEqual([1, 1, 2, 3]);
  });

  it('ranks missed facts before slow ones', () => {
    const answer = (factKey: string, independent: boolean, durationMs: number) => ({
      factKey,
      independent,
      durationMs,
    });
    const history = [
      answer('6x8', true, 9000),
      answer('2x3', true, 2000),
      answer('7x8', false, 2000),
      answer('2x4', true, 2000),
    ];
    expect(weakFactKeys(history)).toEqual(['7x8', '6x8']);
  });
});

describe('classifyError', () => {
  const q = (skill: FactSpec['skill'], factKey: string, form: FactSpec['form'] = 'result') =>
    buildQuestion({ skill, factKey, form }, 'L', 'q', () => 0);

  it.each([
    [q('times-table', '6x8'), 42, 'neighbor-fact'],
    [q('times-table', '6x8'), 54, 'neighbor-fact'],
    [q('times-table', '6x8'), 14, 'added-instead'],
    [q('times-table', '6x8'), null, 'skipped'],
    [q('table-division', '48/6'), 7, 'neighbor-fact'],
    [q('split-multiply', '4x26'), 80, 'split-partial'],
    [q('split-multiply', '4x26'), 94, 'addition-slip'],
    [q('split-multiply', '4x26'), 7, 'other'],
  ])('%#', (question, given, expected) => {
    expect(classifyError(question, given)).toBe(expected);
  });
});
