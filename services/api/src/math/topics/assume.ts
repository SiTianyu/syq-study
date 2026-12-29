import type { MathDifficulty } from '@syq/shared';
import { CHILD_NAMES, pick, randInt, type Rng } from './random.js';
import { fromScenarios, type GeneratedQuestion, type Scenario, type TopicTemplate } from './types.js';

const TOTAL: Record<MathDifficulty, [number, number]> = { 1: [5, 10], 2: [10, 25], 3: [20, 50] };

interface Kind {
  name: string;
  /** Legs, wheels, yuan or seats per one. */
  each: number;
}

interface Mix {
  low: Kind;
  high: Kind;
  unit: string;
  feature: string;
  story: (heads: number, total: number) => string;
}

function solveMix(rng: Rng, difficulty: MathDifficulty, mix: Mix): GeneratedQuestion {
  const heads = randInt(rng, ...TOTAL[difficulty]);
  const highCount = randInt(rng, 1, heads - 1);
  const lowCount = heads - highCount;
  const { low, high, unit, feature } = mix;
  const total = lowCount * low.each + highCount * high.each;
  const askHigh = rng() < 0.5;
  const step = high.each - low.each;
  const assumed = askHigh ? low : high;
  const wanted = askHigh ? high : low;
  const answer = askHigh ? highCount : lowCount;
  const gap = Math.abs(total - assumed.each * heads);
  const equation = askHigh
    ? `(${total}-${low.each}×${heads})÷(${high.each}-${low.each})`
    : `(${high.each}×${heads}-${total})÷(${high.each}-${low.each})`;
  return {
    prompt: `${mix.story(heads, total)}${wanted.name}有多少${unit}？`,
    expectedAnswer: String(answer),
    solution: `假设全是${assumed.name}，应有 ${assumed.each}×${heads}=${assumed.each * heads}（${feature}），和实际相差 ${gap}。\n每有1${unit}${assumed.name}换成${wanted.name}，总数就相差 ${step}，所以${wanted.name}：${gap}÷${step}=${answer}（${unit}）。`,
    equation: `${equation}=□`,
  };
}

const CHICKEN_RABBIT: Mix = {
  low: { name: '鸡', each: 2 },
  high: { name: '兔', each: 4 },
  unit: '只',
  feature: '只脚',
  story: (h, t) => `鸡和兔关在同一个笼子里，从上面数有${h}个头，从下面数有${t}只脚。`,
};

const VEHICLES: Mix = {
  low: { name: '自行车', each: 2 },
  high: { name: '三轮车', each: 3 },
  unit: '辆',
  feature: '个轮子',
  story: (h, t) => `车棚里停着自行车和三轮车一共${h}辆，这些车一共有${t}个轮子。`,
};

const FURNITURE: Mix = {
  low: { name: '三条腿的凳子', each: 3 },
  high: { name: '四条腿的椅子', each: 4 },
  unit: '把',
  feature: '条腿',
  story: (h, t) => `教室里有三条腿的凳子和四条腿的椅子一共${h}把，一共有${t}条腿。`,
};

const NOTES: Mix = {
  low: { name: '2元纸币', each: 2 },
  high: { name: '5元纸币', each: 5 },
  unit: '张',
  feature: '元',
  story: (h, t) => `储蓄罐里有2元和5元的纸币一共${h}张，合起来是${t}元。`,
};

const BOATS: Mix = {
  low: { name: '小船', each: 4 },
  high: { name: '大船', each: 6 },
  unit: '条',
  feature: '人',
  story: (h, t) =>
    `同学们租了大船和小船一共${h}条，大船每条坐6人，小船每条坐4人，每条船都正好坐满，一共坐了${t}人。`,
};

const mixed =
  (mix: Mix): Scenario =>
  (rng, difficulty) =>
    solveMix(rng, difficulty, mix);

const quiz: Scenario = (rng) => {
  const questions = pick(rng, [10, 15, 20, 25]);
  // Wrong answers stay few enough that the score can never go below zero.
  const wrong = randInt(rng, 1, Math.floor((questions * 5) / 7));
  const right = questions - wrong;
  const score = right * 5 - wrong * 2;
  return {
    prompt: `数学竞赛一共${questions}道题，答对一题得5分，答错一题扣2分。${pick(rng, CHILD_NAMES)}每道题都回答了，最后得了${score}分。答对了几道题？`,
    expectedAnswer: String(right),
    solution: `假设全部答对，应得 5×${questions}=${5 * questions}（分），实际少了 ${5 * questions - score} 分。\n答错一题不但得不到5分，还要扣2分，一共少 5+2=7（分），所以答错 ${5 * questions - score}÷7=${wrong}（道），答对 ${questions}-${wrong}=${right}（道）。`,
    equation: `${questions}-(5×${questions}-${score})÷(5+2)=□`,
  };
};

export function assumeTopic(): TopicTemplate {
  return fromScenarios(3, {
    1: [mixed(CHICKEN_RABBIT), mixed(VEHICLES), mixed(FURNITURE)],
    2: [mixed(CHICKEN_RABBIT), mixed(VEHICLES), mixed(NOTES), mixed(BOATS)],
    3: [mixed(CHICKEN_RABBIT), mixed(BOATS), quiz],
  });
}
