import type { MathDifficulty, MathGrade } from '@syq/shared';
import { CHILD_NAMES, pick, randInt, type Rng } from './random.js';
import { fromScenarios, type GeneratedQuestion, type Scenario, type TopicTemplate } from './types.js';

const THINGS = [
  { verb: '种', unit: '棵', noun: '树' },
  { verb: '插', unit: '面', noun: '彩旗' },
  { verb: '摆', unit: '盆', noun: '花' },
  { verb: '装', unit: '盏', noun: '路灯' },
] as const;

/** Spacing and number of gaps, sized to the grade. */
function layout(rng: Rng, difficulty: MathDifficulty, grade: MathGrade) {
  const gap = grade === 2 ? randInt(rng, 2, 9) : randInt(rng, ...SPACING[difficulty]);
  const count = grade === 2 ? randInt(rng, 3, 9) : randInt(rng, ...GAPS[difficulty]);
  return { gap, count, length: gap * count, thing: pick(rng, THINGS) };
}
const SPACING: Record<MathDifficulty, [number, number]> = { 1: [2, 9], 2: [3, 12], 3: [5, 25] };
const GAPS: Record<MathDifficulty, [number, number]> = { 1: [4, 10], 2: [8, 30], 3: [10, 40] };

function solved(prompt: string, answer: number, solution: string, equation: string): GeneratedQuestion {
  return { prompt, expectedAnswer: String(answer), solution, equation: `${equation}=□` };
}

const bothEnds: Scenario = (rng, difficulty, grade) => {
  const { gap, count, length, thing } = layout(rng, difficulty, grade);
  const { verb, unit, noun } = thing;
  return solved(
    `一条长${length}米的小路，在路的一边每隔${gap}米${verb}一${unit}${noun}，两端都${verb}。一共要${verb}多少${unit}${noun}？`,
    count + 1,
    `间隔数：${length}÷${gap}=${count}（个）。两端都${verb}，数量=间隔数+1：${count}+1=${count + 1}（${unit}）。`,
    `${length}÷${gap}+1`,
  );
};

const oneEnd: Scenario = (rng, difficulty, grade) => {
  const { gap, count, length, thing } = layout(rng, difficulty, grade);
  const { verb, unit, noun } = thing;
  return solved(
    `从教学楼门口到校门口的小路长${length}米，在路的一边每隔${gap}米${verb}一${unit}${noun}。校门口那一端要${verb}，教学楼门口那一端不${verb}。一共要${verb}多少${unit}${noun}？`,
    count,
    `间隔数：${length}÷${gap}=${count}（个）。只有一端${verb}，数量=间隔数，所以是 ${count} ${unit}。`,
    `${length}÷${gap}`,
  );
};

const neitherEnd: Scenario = (rng, difficulty, grade) => {
  const { gap, count, length, thing } = layout(rng, difficulty, grade);
  const { verb, unit, noun } = thing;
  return solved(
    `两座楼之间的小路长${length}米，在路的一边每隔${gap}米${verb}一${unit}${noun}，靠着两座楼的两端都不${verb}。一共要${verb}多少${unit}${noun}？`,
    count - 1,
    `间隔数：${length}÷${gap}=${count}（个）。两端都不${verb}，数量=间隔数−1：${count}-1=${count - 1}（${unit}）。`,
    `${length}÷${gap}-1`,
  );
};

const circle: Scenario = (rng, difficulty, grade) => {
  const { gap, count, length, thing } = layout(rng, difficulty, grade);
  const { verb, unit, noun } = thing;
  return solved(
    `一个圆形池塘一周长${length}米，沿着池塘边每隔${gap}米${verb}一${unit}${noun}。一圈一共要${verb}多少${unit}${noun}？`,
    count,
    `围成一圈时，数量=间隔数：${length}÷${gap}=${count}（${unit}）。`,
    `${length}÷${gap}`,
  );
};

const roadLength: Scenario = (rng, difficulty, grade) => {
  const { gap, count, length, thing } = layout(rng, difficulty, grade);
  const { verb, unit, noun } = thing;
  return solved(
    `在一条小路的一边${verb}${noun}，两端都${verb}，一共${verb}了${count + 1}${unit}，相邻两${unit}之间相隔${gap}米。这条小路长多少米？`,
    length,
    `两端都${verb}，间隔数=数量−1：${count + 1}-1=${count}（个）。路长：${count}×${gap}=${length}（米）。`,
    `(${count + 1}-1)×${gap}`,
  );
};

const bothSides: Scenario = (rng, difficulty, grade) => {
  const { gap, count, length, thing } = layout(rng, difficulty, grade);
  const { verb, unit, noun } = thing;
  return solved(
    `一条长${length}米的马路，在马路的两边每隔${gap}米${verb}一${unit}${noun}，两端都${verb}。两边一共要${verb}多少${unit}${noun}？`,
    (count + 1) * 2,
    `一边：${length}÷${gap}+1=${count + 1}（${unit}）。两边：${count + 1}×2=${(count + 1) * 2}（${unit}）。`,
    `(${length}÷${gap}+1)×2`,
  );
};

const spacing: Scenario = (rng, difficulty, grade) => {
  const { gap, count, length, thing } = layout(rng, difficulty, grade);
  const { verb, unit, noun } = thing;
  return solved(
    `在一条长${length}米的小路一边${verb}${count + 1}${unit}${noun}，两端都${verb}，并且相邻两${unit}之间的距离相等。相邻两${unit}之间相隔多少米？`,
    gap,
    `间隔数=数量−1：${count + 1}-1=${count}（个）。每个间隔：${length}÷${count}=${gap}（米）。`,
    `${length}÷(${count + 1}-1)`,
  );
};

const sawing: Scenario = (rng, _difficulty, grade) => {
  const pieces = randInt(rng, 3, grade === 2 ? 8 : 12);
  const minutes = randInt(rng, 2, 9);
  const total = (pieces - 1) * minutes;
  return solved(
    `${pick(rng, CHILD_NAMES)}看工人师傅把一根木头锯成${pieces}段，每锯一次要用${minutes}分钟，锯的时候中间不休息。锯完一共要多少分钟？`,
    total,
    `锯成 ${pieces} 段只需要锯 ${pieces}-1=${pieces - 1}（次）。时间：${pieces - 1}×${minutes}=${total}（分钟）。`,
    `(${pieces}-1)×${minutes}`,
  );
};

const stairs: Scenario = (rng, _difficulty, grade) => {
  const from = randInt(rng, 3, 5);
  const to = randInt(rng, 6, 9);
  const each = randInt(rng, grade === 2 ? 3 : 8, grade === 2 ? 9 : 20);
  const time = (from - 1) * each;
  const total = (to - 1) * each;
  return solved(
    `${pick(rng, CHILD_NAMES)}从1楼走到${from}楼用了${time}秒。照这样的速度，从1楼走到${to}楼一共要用多少秒？`,
    total,
    `从1楼到${from}楼只走了 ${from - 1} 层楼梯，每层用 ${time}÷${from - 1}=${each}（秒）。到${to}楼要走 ${to - 1} 层：${each}×${to - 1}=${total}（秒）。`,
    `${time}÷(${from}-1)×(${to}-1)`,
  );
};

const chimes: Scenario = (rng) => {
  const from = randInt(rng, 3, 5);
  const to = randInt(rng, 6, 12);
  const each = randInt(rng, 2, 5);
  const time = (from - 1) * each;
  const total = (to - 1) * each;
  return solved(
    `钟楼的大钟敲${from}下用了${time}秒（从敲第1下开始计时，到敲最后1下为止）。照这样，敲${to}下要用多少秒？`,
    total,
    `敲 ${from} 下中间有 ${from - 1} 个间隔，每个间隔 ${time}÷${from - 1}=${each}（秒）。敲 ${to} 下有 ${to - 1} 个间隔：${each}×${to - 1}=${total}（秒）。`,
    `${time}÷(${from}-1)×(${to}-1)`,
  );
};

export function intervalTopic(grade: MathGrade): TopicTemplate {
  return fromScenarios(grade, {
    1: [bothEnds, roadLength, sawing],
    2: [oneEnd, neitherEnd, circle, sawing, roadLength],
    3: [stairs, chimes, bothSides, spacing, neitherEnd],
  });
}
