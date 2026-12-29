import type { MathDifficulty, MathGrade } from '@syq/shared';
import { CHILD_NAMES, pick, randInt } from './random.js';
import { fromScenarios, type GeneratedQuestion, type Scenario, type TopicTemplate } from './types.js';

const BLANK = '（　）';

function sequenceQuestion(
  terms: readonly number[],
  blankAt: number,
  explanation: string,
  equation: string,
): GeneratedQuestion {
  const shown = terms.map((t, i) => (i === blankAt ? BLANK : String(t))).join('，');
  const answer = terms[blankAt]!;
  return {
    prompt: `找规律，在（　）里填上合适的数：${shown}`,
    expectedAnswer: String(answer),
    solution: `${explanation}\n所以（　）里应填 ${answer}。`,
    equation,
  };
}

const STEP_RANGE: Record<MathGrade, Record<MathDifficulty, [number, number]>> = {
  2: { 1: [2, 5], 2: [3, 9], 3: [6, 12] },
  3: { 1: [3, 9], 2: [6, 25], 3: [11, 60] },
};

const arithmetic: Scenario = (rng, difficulty, grade) => {
  const step = randInt(rng, ...STEP_RANGE[grade][difficulty]);
  const start = randInt(rng, 1, grade === 2 ? 30 : 200);
  const terms = Array.from({ length: 6 }, (_, i) => start + i * step);
  const falling = rng() < 0.4;
  if (falling) terms.reverse();
  const blankAt = difficulty === 1 ? 5 : randInt(rng, difficulty === 2 ? 2 : 1, 4);
  const sign = falling ? '-' : '+';
  const previous = terms[blankAt - 1]!;
  return sequenceQuestion(
    terms,
    blankAt,
    `相邻两个数每次${falling ? '减少' : '增加'} ${step}：${previous}${sign}${step}=${terms[blankAt]}。`,
    `${previous}${sign}${step}=□`,
  );
};

const growingGaps: Scenario = (rng, difficulty) => {
  const inc = difficulty === 3 ? randInt(rng, 2, 3) : 1;
  const firstGap = difficulty === 1 ? 1 : randInt(rng, 1, 4);
  const terms = [randInt(rng, 1, 20)];
  for (let i = 0; i < 5; i++) terms.push(terms[i]! + firstGap + i * inc);
  const gap = firstGap + 4 * inc;
  const gaps = Array.from({ length: 4 }, (_, i) => firstGap + i * inc).join('、');
  return sequenceQuestion(
    terms,
    5,
    `相邻两个数的差依次是 ${gaps}，每次多 ${inc}，下一个差是 ${gap}：${terms[4]}+${gap}=${terms[5]}。`,
    `${terms[4]}+${gap}=□`,
  );
};

const interleaved: Scenario = (rng) => {
  const up = randInt(rng, 1, 5);
  const down = randInt(rng, 1, 4);
  const a = randInt(rng, 1, 20);
  const b = randInt(rng, 3 * down + 1, 3 * down + 30);
  const terms = Array.from({ length: 8 }, (_, i) =>
    i % 2 === 0 ? a + (i / 2) * up : b - ((i - 1) / 2) * down,
  );
  const blankAt = randInt(rng, 6, 7);
  const previous = terms[blankAt - 2]!;
  const sign = blankAt % 2 === 0 ? '+' : '-';
  const step = blankAt % 2 === 0 ? up : down;
  return sequenceQuestion(
    terms,
    blankAt,
    `隔一个数看一次，是两组数：第1、3、5、7个数每次增加 ${up}，第2、4、6、8个数每次减少 ${down}。${previous}${sign}${step}=${terms[blankAt]}。`,
    `${previous}${sign}${step}=□`,
  );
};

const doubling: Scenario = (rng, _difficulty, grade) => {
  const extra = pick(rng, [-1, 0, 1, 2]);
  const terms = [randInt(rng, 2, grade === 2 ? 4 : 12)];
  for (let i = 0; i < 4; i++) terms.push(terms[i]! * 2 + extra);
  const tail = extra === 0 ? '' : extra > 0 ? `+${extra}` : `${extra}`;
  const rule = extra === 0 ? '' : extra > 0 ? `再加 ${extra}` : `再减 ${-extra}`;
  return sequenceQuestion(
    terms,
    4,
    `后一个数 = 前一个数×2${rule}：${terms[3]}×2${tail}=${terms[4]}。`,
    `${terms[3]}×2${tail}=□`,
  );
};

const sumOfPrevious: Scenario = (rng, _difficulty, grade) => {
  const a = randInt(rng, 1, grade === 2 ? 5 : 30);
  const terms = [a, a + randInt(rng, 1, grade === 2 ? 5 : 30)];
  for (let i = 2; i < 6; i++) terms.push(terms[i - 1]! + terms[i - 2]!);
  return sequenceQuestion(
    terms,
    5,
    `从第3个数起，每个数都等于前面两个数的和：${terms[3]}+${terms[4]}=${terms[5]}。`,
    `${terms[3]}+${terms[4]}=□`,
  );
};

const SHAPES = [
  { name: '三角形', first: 3, step: 2 },
  { name: '正方形', first: 4, step: 3 },
  { name: '六边形', first: 6, step: 5 },
] as const;

const sticks: Scenario = (rng, difficulty, grade) => {
  const { name, first, step } = pick(rng, SHAPES);
  const n = difficulty === 1 ? randInt(rng, 5, 8) : randInt(rng, 9, grade === 2 ? 15 : 40);
  const total = first + (n - 1) * step;
  return {
    prompt: `${pick(rng, CHILD_NAMES)}用小棒摆一排${name}，相邻的两个${name}共用一根小棒。摆1个用${first}根，摆2个用${first + step}根，摆3个用${first + 2 * step}根。照这样摆下去，摆${n}个${name}一共要用多少根小棒？`,
    expectedAnswer: String(total),
    solution: `第1个用 ${first} 根，以后每多摆1个就多用 ${step} 根。\n${first}+(${n}-1)×${step}=${total}（根）`,
    equation: `${first}+(${n}-1)×${step}=□`,
  };
};

export function patternTopic(grade: MathGrade): TopicTemplate {
  return fromScenarios(grade, {
    1: [arithmetic, sticks, growingGaps],
    2: [arithmetic, growingGaps, interleaved, sticks],
    3: [growingGaps, interleaved, doubling, sumOfPrevious],
  });
}
