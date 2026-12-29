import { describe, expect, it } from 'vitest';
import type { MathDifficulty } from '@syq/shared';
import { openInMemory } from '../../db/connection.js';
import { checkArithmetic, verifyEquation } from '../arithmetic.js';
import { TEMPLATELESS_TOPIC_IDS, TOPIC_TEMPLATES, type GeneratedQuestion } from './index.js';
import { seededRng } from './random.js';

const DIFFICULTIES: MathDifficulty[] = [1, 2, 3];
const SEEDS = 200;

function sample(topicId: string, difficulty: MathDifficulty): GeneratedQuestion[] {
  const template = TOPIC_TEMPLATES.get(topicId)!;
  return Array.from({ length: SEEDS }, (_, seed) => template.generate(seededRng(seed), difficulty));
}

// Period answers are also colours, weekdays or a single character.
const PERIOD_ANSWER = /^(\d+|.色|星期[一二三四五六日]|\p{Script=Han})$/u;

it('every registered topic is a seeded knowledge point', () => {
  const db = openInMemory();
  const exists = db.prepare('SELECT 1 FROM knowledge_points WHERE id = ?');
  for (const id of [...TOPIC_TEMPLATES.keys(), ...TEMPLATELESS_TOPIC_IDS]) expect(exists.get(id), id).toBeDefined();
  db.close();
});

describe.each([...TOPIC_TEMPLATES.keys()])('%s', (topicId) => {
  it.each(DIFFICULTIES)('difficulty %i produces sound questions', (difficulty) => {
    const questions = sample(topicId, difficulty);
    for (const q of questions) {
      const text = `${q.prompt}\n${q.solution}\n${q.expectedAnswer}`;
      expect(text).not.toMatch(/undefined|NaN|Infinity|\d\.\d/);
      expect(q.prompt).not.toMatch(/(^|[^\d（])-\d/);
      expect(q.expectedAnswer).toMatch(topicId.endsWith('.period') ? PERIOD_ANSWER : /^\d+$/);
      if (q.equation) expect(verifyEquation(q.equation, q.expectedAnswer), `${q.equation} ${q.prompt}`).toBe('match');
      // Every worked step shown to the parent must be arithmetically right.
      for (const [step] of q.solution.matchAll(/[\d(][\d+\-−×÷()]*[+\-−×÷][\d+\-−×÷()]*=\d+(?![\d…+\-−×÷])/g)) {
        expect(checkArithmetic(step)?.correct, `${step} in ${q.solution}`).toBe(true);
      }
      if (topicId.startsWith('math.g2.')) {
        for (const n of q.prompt.match(/\d+/g) ?? []) expect(Number(n), q.prompt).toBeLessThanOrEqual(100);
      }
    }
    // Enough variety to fill a whole worksheet from one topic.
    expect(new Set(questions.map((q) => q.prompt)).size).toBeGreaterThanOrEqual(30);
  });
});

it('is reproducible from the seed', () => {
  const template = TOPIC_TEMPLATES.get('math.g3.thinking.assume')!;
  expect(template.generate(seededRng(7), 2)).toEqual(template.generate(seededRng(7), 2));
});

type Check = [RegExp, (m: string[], answer: number) => void];

function twoParts(big: number, small: number): void {
  expect(Number.isInteger(big) && Number.isInteger(small)).toBe(true);
  expect(small).toBeGreaterThan(0);
  expect(big).toBeGreaterThan(0);
}

const SUM_DIFF: Check[] = [
  [
    /^(\S+?)和\S+?一共有(\d+)张贴画，\S+?比\S+?多(\d+)张。(\S+?)有多少张/,
    ([big, sum, diff, asked], x) => {
      const b = asked === big ? x : Number(sum) - x;
      twoParts(b, Number(sum) - b);
      expect(b - (Number(sum) - b)).toBe(Number(diff));
    },
  ],
  [
    /故事书和科技书一共(\d+)本，故事书比科技书多(\d+)本。(故事书|科技书)有/,
    ([sum, diff, asked], x) => {
      const b = asked === '故事书' ? x : Number(sum) - x;
      twoParts(b, Number(sum) - b);
      expect(b - (Number(sum) - b)).toBe(Number(diff));
    },
  ],
  [
    /周长是(\d+)厘米，长比宽多(\d+)厘米。这个长方形的(长|宽)是/,
    ([perimeter, diff, asked], x) => {
      const length = asked === '长' ? x : Number(perimeter) / 2 - x;
      const width = Number(perimeter) / 2 - length;
      twoParts(length, width);
      expect(length - width).toBe(Number(diff));
    },
  ],
  [
    /^(\S+?)和\S+?一共有(\d+)颗糖。如果\S+?给\S+?(\d+)颗，两人的糖就一样多了。(\S+?)原来/,
    ([giver, sum, given, asked], x) => {
      const a = asked === giver ? x : Number(sum) - x;
      const b = Number(sum) - a;
      twoParts(a, b);
      expect(a - Number(given)).toBe(b + Number(given));
    },
  ],
];

const SUM_TIMES: Check[] = [
  [
    /^(\S+?)和\S+?一共有(\d+)本书，\S+?的书的本数是\S+?的(\d+)倍。(\S+?)有多少本/,
    ([big, sum, times, asked], x) => {
      const small = asked === big ? x / Number(times) : x;
      twoParts(small * Number(times), small);
      expect(small * Number(times) + small).toBe(Number(sum));
    },
  ],
  [
    /苹果树和梨树一共(\d+)棵，苹果树的棵数是梨树的(\d+)倍。(苹果树|梨树)有/,
    ([sum, times, asked], x) => {
      const small = asked === '苹果树' ? x / Number(times) : x;
      twoParts(small * Number(times), small);
      expect(small * Number(times) + small).toBe(Number(sum));
    },
  ],
  [
    /周长是(\d+)厘米，长是宽的(\d+)倍。这个长方形的(长|宽)是/,
    ([perimeter, times, asked], x) => {
      const width = asked === '长' ? x / Number(times) : x;
      twoParts(width * Number(times), width);
      expect(2 * (width * Number(times) + width)).toBe(Number(perimeter));
    },
  ],
  [
    /一共(\d+)棵，苹果树的棵数比梨树的(\d+)倍(多|少)(\d+)棵。梨树有/,
    ([sum, times, way, rest], x) => {
      const big = x * Number(times) + (way === '多' ? 1 : -1) * Number(rest);
      twoParts(big, x);
      expect(big + x).toBe(Number(sum));
    },
  ],
];

const DIFF_TIMES: Check[] = [
  [
    /^(\S+?)的书的本数是\S+?的(\d+)倍，\S+?比\S+?多(\d+)本。(\S+?)有多少本/,
    ([big, times, diff, asked], x) => {
      const small = asked === big ? x / Number(times) : x;
      twoParts(small * Number(times), small);
      expect(small * Number(times) - small).toBe(Number(diff));
    },
  ],
  [
    /母鸡的只数是公鸡的(\d+)倍，母鸡比公鸡多(\d+)只。(母鸡|公鸡)有/,
    ([times, diff, asked], x) => {
      const small = asked === '母鸡' ? x / Number(times) : x;
      twoParts(small * Number(times), small);
      expect(small * Number(times) - small).toBe(Number(diff));
    },
  ],
  [
    /爸爸今年的年龄是\S+?的(\d+)倍，爸爸比\S+?大(\d+)岁。今年(\S+?)多少岁/,
    ([times, diff, asked], x) => {
      const small = asked === '爸爸' ? x / Number(times) : x;
      twoParts(small * Number(times), small);
      expect(small * Number(times) - small).toBe(Number(diff));
    },
  ],
  [
    /红绳的长度是蓝绳的(\d+)倍，红绳比蓝绳长(\d+)米。(红绳|蓝绳)长/,
    ([times, diff, asked], x) => {
      const small = asked === '红绳' ? x / Number(times) : x;
      twoParts(small * Number(times), small);
      expect(small * Number(times) - small).toBe(Number(diff));
    },
  ],
  [
    /故事书的本数比科技书的(\d+)倍(多|少)(\d+)本，故事书比科技书多(\d+)本。科技书有/,
    ([times, way, rest, diff], x) => {
      const big = x * Number(times) + (way === '多' ? 1 : -1) * Number(rest);
      twoParts(big, x);
      expect(big - x).toBe(Number(diff));
    },
  ],
];

/** Heads and the asked-for kind give the other count; together they must reproduce the total. */
function mix(pattern: RegExp, low: [string, number], high: [string, number]): Check {
  return [
    pattern,
    ([heads, total, asked], x) => {
      const highCount = asked === high[0] ? x : Number(heads) - x;
      const lowCount = Number(heads) - highCount;
      twoParts(highCount, lowCount);
      expect([low[0], high[0]]).toContain(asked);
      expect(lowCount * low[1] + highCount * high[1]).toBe(Number(total));
    },
  ];
}

const ASSUME: Check[] = [
  mix(/上面数有(\d+)个头，从下面数有(\d+)只脚。(鸡|兔)有/, ['鸡', 2], ['兔', 4]),
  mix(/一共(\d+)辆，这些车一共有(\d+)个轮子。(自行车|三轮车)有/, ['自行车', 2], ['三轮车', 3]),
  mix(/一共(\d+)把，一共有(\d+)条腿。(\S+?)有多少把/, ['三条腿的凳子', 3], ['四条腿的椅子', 4]),
  mix(/纸币一共(\d+)张，合起来是(\d+)元。(2元纸币|5元纸币)有/, ['2元纸币', 2], ['5元纸币', 5]),
  mix(/一共(\d+)条，大船每条坐6人.*一共坐了(\d+)人。(大船|小船)有/, ['小船', 4], ['大船', 6]),
  [
    /竞赛一共(\d+)道题，答对一题得5分，答错一题扣2分。.*得了(\d+)分/,
    ([questions, score], x) => {
      twoParts(x, Number(questions) - x);
      expect(5 * x - 2 * (Number(questions) - x)).toBe(Number(score));
    },
  ],
];

describe.each([
  ['math.g3.thinking.sum-diff', SUM_DIFF],
  ['math.g3.thinking.sum-times', SUM_TIMES],
  ['math.g3.thinking.diff-times', DIFF_TIMES],
  ['math.g3.thinking.assume', ASSUME],
] as const)('%s answers satisfy the conditions in the prompt', (topicId, checks) => {
  it.each(DIFFICULTIES)('difficulty %i', (difficulty) => {
    for (const q of sample(topicId, difficulty)) {
      const matching = checks.filter(([pattern]) => pattern.test(q.prompt));
      expect(matching, q.prompt).toHaveLength(1);
      const [pattern, check] = matching[0]!;
      check(pattern.exec(q.prompt)!.slice(1), Number(q.expectedAnswer));
    }
  });
});
