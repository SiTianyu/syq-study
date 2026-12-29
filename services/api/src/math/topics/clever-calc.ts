import { pick, randInt, type Rng } from './random.js';
import { fromScenarios, type GeneratedQuestion, type Scenario, type TopicTemplate } from './types.js';

function calc(expression: string, value: number, how: string): GeneratedQuestion {
  return {
    prompt: `用简便方法计算：${expression}=（　）`,
    expectedAnswer: String(value),
    solution: how,
    equation: `${expression}=□`,
  };
}

/** Two-digit number that is not already a whole ten, so pairing it up is worth doing. */
function awkward(rng: Rng, min: number, max: number): number {
  const n = randInt(rng, min, max);
  return n % 10 === 0 ? n + 1 : n;
}

const pairAdd: Scenario = (rng) => {
  const round = pick(rng, [30, 40, 50, 60, 70]);
  const a = awkward(rng, 11, round - 12);
  const c = round - a;
  const b = randInt(rng, 11, 100 - round);
  return calc(
    `${a}+${b}+${c}`,
    round + b,
    `先把能凑成整十的两个数相加：${a}+${c}=${round}，再算 ${round}+${b}=${round + b}。`,
  );
};

const pairSubtract: Scenario = (rng) => {
  const round = pick(rng, [30, 40, 50, 60]);
  const a = awkward(rng, 11, round - 12);
  const b = round - a;
  const x = randInt(rng, round + 11, 99);
  return calc(
    `${x}-${a}-${b}`,
    x - round,
    `连续减两个数，等于减去它们的和：${a}+${b}=${round}，${x}-${round}=${x - round}。`,
  );
};

const nearTenAdd: Scenario = (rng) => {
  const ten = pick(rng, [20, 30, 40, 50]);
  const short = randInt(rng, 1, 2);
  const a = randInt(rng, 13, 100 - ten);
  const near = ten - short;
  return calc(
    `${a}+${near}`,
    a + near,
    `把 ${near} 看成 ${ten}，多加了 ${short}，要减回来：${a}+${ten}-${short}=${a + near}。`,
  );
};

const nearTenSubtract: Scenario = (rng) => {
  const ten = pick(rng, [20, 30, 40, 50]);
  const short = randInt(rng, 1, 2);
  const a = randInt(rng, ten + 11, 99);
  const near = ten - short;
  return calc(
    `${a}-${near}`,
    a - near,
    `把 ${near} 看成 ${ten}，多减了 ${short}，要加回来：${a}-${ten}+${short}=${a - near}。`,
  );
};

const twoPairs: Scenario = (rng) => {
  const first = pick(rng, [30, 40, 50]);
  const second = pick(rng, [20, 30, 40, 50]);
  const a = awkward(rng, 11, first - 12);
  const b = awkward(rng, 3, second - 4);
  const c = first - a;
  const d = second - b;
  return calc(
    `${a}+${b}+${c}+${d}`,
    first + second,
    `两两凑成整十：(${a}+${c})+(${b}+${d})=${first}+${second}=${first + second}。`,
  );
};

const evenlySpaced: Scenario = (rng) => {
  const step = randInt(rng, 1, 3);
  const middle = randInt(rng, 2 * step + 1, 20);
  const terms = [-2, -1, 0, 1, 2].map((i) => middle + i * step);
  return calc(
    terms.join('+'),
    middle * 5,
    `5个数每次多 ${step}，中间的数是 ${middle}，两头的数一多一少正好补齐，相当于 5 个 ${middle}：${middle}×5=${middle * 5}。`,
  );
};

const nearSameBase: Scenario = (rng) => {
  const base = 20;
  const offsets = Array.from({ length: 4 }, () => pick(rng, [-3, -2, -1, 1, 2, 3]));
  const net = offsets.reduce((sum, o) => sum + o, 0);
  const expression = offsets.map((o) => base + o).join('+');
  const signed = offsets.map((o) => (o > 0 ? `+${o}` : String(o))).join('');
  return calc(
    expression,
    base * 4 + net,
    `4个数都接近 ${base}，先当成 4 个 ${base}，再把多的加上、少的减去：${base}×4${signed}=${base * 4 + net}。`,
  );
};

export function cleverCalcTopic(): TopicTemplate {
  return fromScenarios(2, {
    1: [pairAdd, pairSubtract, nearTenAdd],
    2: [twoPairs, nearTenAdd, nearTenSubtract, pairAdd, pairSubtract],
    3: [twoPairs, evenlySpaced, nearSameBase],
  });
}
