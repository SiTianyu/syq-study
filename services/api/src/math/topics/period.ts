import type { MathDifficulty } from '@syq/shared';
import { CHILD_NAMES, pick, randInt, type Rng } from './random.js';
import { fromScenarios, type Scenario, type TopicTemplate } from './types.js';

const POSITION: Record<MathDifficulty, [number, number]> = { 1: [10, 30], 2: [25, 80], 3: [50, 200] };
const COLORS = ['红', '黄', '蓝', '绿', '紫'] as const;
const PHRASES = ['我们爱数学', '祖国在我心中', '好好学习天天向上', '春夏秋冬', '欢迎来到动物园'] as const;
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'] as const;

/** Explains where the n-th element falls in a cycle of length `size`. */
function locate(n: number, size: number): { text: string; index: number } {
  const full = Math.floor(n / size);
  const rest = n % size;
  return rest === 0
    ? { text: `${n}÷${size}=${full}，没有余数，是一组中的最后一个`, index: size - 1 }
    : { text: `${n}÷${size}=${full}……${rest}，是新一组中的第${rest}个`, index: rest - 1 };
}

function wholeGroups(n: number, size: number): string {
  const full = Math.floor(n / size);
  const rest = n % size;
  return rest === 0 ? `${n}÷${size}=${full}，正好是 ${full} 组` : `${n}÷${size}=${full}……${rest}`;
}

function shuffled<T>(rng: Rng, list: readonly T[]): T[] {
  const pool = [...list];
  const out: T[] = [];
  while (pool.length > 0) out.push(...pool.splice(randInt(rng, 0, pool.length - 1), 1));
  return out;
}

function colorCycle(rng: Rng) {
  const groups = shuffled(rng, COLORS)
    .slice(0, randInt(rng, 2, 3))
    .map((color) => ({ color, size: randInt(rng, 1, 3) }));
  const cycle = groups.flatMap((g) => Array.from({ length: g.size }, () => g.color));
  const object = pick(rng, [
    { unit: '个', name: '气球' },
    { unit: '盏', name: '彩灯' },
    { unit: '颗', name: '珠子' },
  ]);
  const order = groups.map((g) => `${g.size}${object.unit}${g.color}色`).join('、');
  return {
    cycle,
    object,
    intro: `${pick(rng, CHILD_NAMES)}按照${order}的顺序，把${object.name}一${object.unit}接一${object.unit}地排成一排，并一直重复下去。`,
  };
}

const colorAt: Scenario = (rng, difficulty) => {
  const { cycle, object, intro } = colorCycle(rng);
  const n = randInt(rng, ...POSITION[difficulty]);
  const { text, index } = locate(n, cycle.length);
  const answer = `${cycle[index]}色`;
  return {
    prompt: `${intro}第${n}${object.unit}${object.name}是什么颜色？`,
    expectedAnswer: answer,
    solution: `每 ${cycle.length} ${object.unit}为一组。${text}，所以是${answer}。`,
  };
};

const colorCount: Scenario = (rng, difficulty) => {
  const { cycle, object, intro } = colorCycle(rng);
  const n = randInt(rng, ...POSITION[difficulty]);
  const color = pick(rng, cycle);
  const perCycle = cycle.filter((c) => c === color).length;
  const full = Math.floor(n / cycle.length);
  const extra = cycle.slice(0, n % cycle.length).filter((c) => c === color).length;
  const total = full * perCycle + extra;
  return {
    prompt: `${intro}前${n}${object.unit}${object.name}里，${color}色的有多少${object.unit}？`,
    expectedAnswer: String(total),
    solution: `每 ${cycle.length} ${object.unit}为一组，每组有 ${perCycle} ${object.unit}${color}色。${wholeGroups(n, cycle.length)}，余下的部分里有 ${extra} ${object.unit}${color}色。\n${full}×${perCycle}+${extra}=${total}（${object.unit}）`,
    equation: `${full}×${perCycle}+${extra}=□`,
  };
};

function digitCycle(rng: Rng) {
  const cycle = shuffled(rng, [1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, randInt(rng, 3, 5));
  const shown = [...cycle, ...cycle].join('，');
  return { cycle, intro: `${pick(rng, CHILD_NAMES)}按规律写了一串数：${shown}……（每${cycle.length}个数重复一次）。` };
}

const digitAt: Scenario = (rng, difficulty) => {
  const { cycle, intro } = digitCycle(rng);
  const n = randInt(rng, ...POSITION[difficulty]);
  const { text, index } = locate(n, cycle.length);
  return {
    prompt: `${intro}第${n}个数是几？`,
    expectedAnswer: String(cycle[index]),
    solution: `每 ${cycle.length} 个数为一组。${text}，所以是 ${cycle[index]}。`,
  };
};

const digitSum: Scenario = (rng, difficulty) => {
  const { cycle, intro } = digitCycle(rng);
  const n = randInt(rng, ...POSITION[difficulty]);
  const full = Math.floor(n / cycle.length);
  const block = cycle.reduce((s, d) => s + d, 0);
  const extra = cycle.slice(0, n % cycle.length).reduce((s, d) => s + d, 0);
  const total = full * block + extra;
  return {
    prompt: `${intro}这串数的前${n}个数相加，和是多少？`,
    expectedAnswer: String(total),
    solution: `一组的和：${cycle.join('+')}=${block}。${wholeGroups(n, cycle.length)}，余下的数的和是 ${extra}。\n${full}×${block}+${extra}=${total}`,
    equation: `${full}×${block}+${extra}=□`,
  };
};

const characterAt: Scenario = (rng, difficulty) => {
  const phrase = pick(rng, PHRASES);
  const chars = [...phrase];
  const n = randInt(rng, ...POSITION[difficulty]);
  const { text, index } = locate(n, chars.length);
  return {
    prompt: `${pick(rng, CHILD_NAMES)}把“${phrase}”这几个字按顺序反复地写：${phrase}${phrase}……第${n}个字是什么？`,
    expectedAnswer: chars[index]!,
    solution: `每 ${chars.length} 个字为一组。${text}，所以是“${chars[index]}”。`,
  };
};

const weekday: Scenario = (rng, difficulty) => {
  const today = randInt(rng, 0, 6);
  const days = randInt(rng, ...POSITION[difficulty]);
  const rest = days % 7;
  const answer = `星期${WEEKDAYS[(today + rest) % 7]}`;
  return {
    prompt: `${pick(rng, CHILD_NAMES)}发现今天是星期${WEEKDAYS[today]}。再过${days}天是星期几？`,
    expectedAnswer: answer,
    solution: `每 7 天重复一次。${days}÷7=${Math.floor(days / 7)}……${rest}，从星期${WEEKDAYS[today]}再往后数 ${rest} 天，是${answer}。`,
  };
};

export function periodTopic(): TopicTemplate {
  return fromScenarios(3, {
    1: [colorAt, digitAt, characterAt],
    2: [colorAt, weekday, characterAt, digitAt],
    3: [weekday, colorCount, digitSum],
  });
}
