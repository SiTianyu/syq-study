// 和差 / 和倍 / 差倍: two quantities, find one of them from how they relate.
import type { MathDifficulty } from '@syq/shared';
import { pick, pickTwoNames, randInt, type Rng } from './random.js';
import { fromScenarios, type GeneratedQuestion, type Scenario, type TopicTemplate } from './types.js';

type Ranges = Record<MathDifficulty, [number, number]>;

const SMALL: Ranges = { 1: [5, 30], 2: [20, 120], 3: [60, 300] };
const DIFF: Ranges = { 1: [2, 20], 2: [10, 60], 3: [30, 200] };
const UNIT: Ranges = { 1: [3, 20], 2: [12, 60], 3: [25, 100] };
const TIMES: Ranges = { 1: [2, 3], 2: [2, 5], 3: [3, 6] };

const within = (rng: Rng, ranges: Ranges, difficulty: MathDifficulty): number =>
  randInt(rng, ...ranges[difficulty]);

function solved(prompt: string, answer: number, solution: string, equation: string): GeneratedQuestion {
  return { prompt, expectedAnswer: String(answer), solution, equation: `${equation}=□` };
}

interface Pair {
  big: string;
  small: string;
  unit: string;
}

function sumDiffAnswer(rng: Rng, prompt: string, pair: Pair, sum: number, diff: number) {
  const big = (sum + diff) / 2;
  const small = (sum - diff) / 2;
  const askBig = rng() < 0.5;
  return solved(
    `${prompt}${askBig ? pair.big : pair.small}有多少${pair.unit}？`,
    askBig ? big : small,
    askBig
      ? `大数=(和+差)÷2：(${sum}+${diff})÷2=${big}（${pair.unit}）。`
      : `小数=(和−差)÷2：(${sum}-${diff})÷2=${small}（${pair.unit}）。`,
    askBig ? `(${sum}+${diff})÷2` : `(${sum}-${diff})÷2`,
  );
}

const sumDiffStickers: Scenario = (rng, difficulty) => {
  const [a, b] = pickTwoNames(rng);
  const small = within(rng, SMALL, difficulty);
  const diff = within(rng, DIFF, difficulty);
  const sum = small * 2 + diff;
  return sumDiffAnswer(
    rng,
    `${a}和${b}一共有${sum}张贴画，${a}比${b}多${diff}张。`,
    { big: a, small: b, unit: '张' },
    sum,
    diff,
  );
};

const sumDiffBooks: Scenario = (rng, difficulty) => {
  const small = within(rng, SMALL, difficulty);
  const diff = within(rng, DIFF, difficulty);
  const sum = small * 2 + diff;
  return sumDiffAnswer(
    rng,
    `学校图书角有故事书和科技书一共${sum}本，故事书比科技书多${diff}本。`,
    { big: '故事书', small: '科技书', unit: '本' },
    sum,
    diff,
  );
};

const sumDiffRectangle: Scenario = (rng, difficulty) => {
  const width = within(rng, UNIT, difficulty);
  const diff = within(rng, DIFF, difficulty);
  const half = width * 2 + diff;
  const askLength = rng() < 0.5;
  const answer = askLength ? width + diff : width;
  const sign = askLength ? '+' : '-';
  return solved(
    `一个长方形的周长是${half * 2}厘米，长比宽多${diff}厘米。这个长方形的${askLength ? '长' : '宽'}是多少厘米？`,
    answer,
    `长与宽的和是周长的一半：${half * 2}÷2=${half}（厘米）。${askLength ? '长' : '宽'}=(${half}${sign}${diff})÷2=${answer}（厘米）。`,
    `(${half * 2}÷2${sign}${diff})÷2`,
  );
};

const sumDiffGive: Scenario = (rng, difficulty) => {
  const [a, b] = pickTwoNames(rng);
  const each = within(rng, SMALL, difficulty) + 5;
  const given = randInt(rng, 2, each - 2);
  const sum = each * 2;
  const askFirst = rng() < 0.5;
  const answer = askFirst ? each + given : each - given;
  const sign = askFirst ? '+' : '-';
  return solved(
    `${a}和${b}一共有${sum}颗糖。如果${a}给${b}${given}颗，两人的糖就一样多了。${askFirst ? a : b}原来有多少颗糖？`,
    answer,
    `给过之后每人有 ${sum}÷2=${each}（颗）。${askFirst ? `${a}原来比这多给出去的 ${given} 颗` : `${b}原来比这少收到的 ${given} 颗`}：${each}${sign}${given}=${answer}（颗）。`,
    `${sum}÷2${sign}${given}`,
  );
};

export function sumDiffTopic(): TopicTemplate {
  return fromScenarios(3, {
    1: [sumDiffStickers, sumDiffBooks, sumDiffRectangle],
    2: [sumDiffStickers, sumDiffBooks, sumDiffRectangle, sumDiffGive],
    3: [sumDiffBooks, sumDiffRectangle, sumDiffGive],
  });
}

function sumTimesAnswer(rng: Rng, prompt: string, pair: Pair, x: number, times: number) {
  const sum = x * (times + 1);
  const askBig = rng() < 0.5;
  return solved(
    `${prompt}${askBig ? pair.big : pair.small}有多少${pair.unit}？`,
    askBig ? x * times : x,
    `把${pair.small}看作1份，${pair.big}就是${times}份，一共 ${times}+1=${times + 1} 份。\n1份：${sum}÷${times + 1}=${x}（${pair.unit}）${askBig ? `；${pair.big}：${x}×${times}=${x * times}（${pair.unit}）` : ''}。`,
    askBig ? `${sum}÷(${times}+1)×${times}` : `${sum}÷(${times}+1)`,
  );
}

const sumTimesShelf: Scenario = (rng, difficulty) => {
  const [a, b] = pickTwoNames(rng);
  const x = within(rng, UNIT, difficulty);
  const times = within(rng, TIMES, difficulty);
  return sumTimesAnswer(
    rng,
    `${a}和${b}一共有${x * (times + 1)}本书，${a}的书的本数是${b}的${times}倍。`,
    { big: a, small: b, unit: '本' },
    x,
    times,
  );
};

const sumTimesOrchard: Scenario = (rng, difficulty) => {
  const x = within(rng, UNIT, difficulty);
  const times = within(rng, TIMES, difficulty);
  return sumTimesAnswer(
    rng,
    `果园里有苹果树和梨树一共${x * (times + 1)}棵，苹果树的棵数是梨树的${times}倍。`,
    { big: '苹果树', small: '梨树', unit: '棵' },
    x,
    times,
  );
};

const sumTimesRectangle: Scenario = (rng, difficulty) => {
  const width = within(rng, UNIT, difficulty);
  const times = within(rng, TIMES, difficulty);
  const half = width * (times + 1);
  const askLength = rng() < 0.5;
  const tail = askLength ? `×${times}` : '';
  const answer = askLength ? width * times : width;
  return solved(
    `一个长方形的周长是${half * 2}厘米，长是宽的${times}倍。这个长方形的${askLength ? '长' : '宽'}是多少厘米？`,
    answer,
    `长与宽的和：${half * 2}÷2=${half}（厘米）。宽是1份，长是${times}份：宽=${half}÷${times + 1}=${width}（厘米）${askLength ? `，长=${width}×${times}=${answer}（厘米）` : ''}。`,
    `${half * 2}÷2÷(${times}+1)${tail}`,
  );
};

const sumTimesOffset: Scenario = (rng, difficulty) => {
  const x = within(rng, UNIT, difficulty);
  const times = within(rng, TIMES, difficulty);
  const rest = randInt(rng, 2, x - 2);
  const more = rng() < 0.5;
  const sum = x * (times + 1) + (more ? rest : -rest);
  const undo = more ? '-' : '+';
  return solved(
    `果园里有苹果树和梨树一共${sum}棵，苹果树的棵数比梨树的${times}倍${more ? '多' : '少'}${rest}棵。梨树有多少棵？`,
    x,
    `把梨树看作1份。${more ? `总数去掉多出的 ${rest} 棵` : `总数补上少的 ${rest} 棵`}，正好是 ${times + 1} 份：(${sum}${undo}${rest})÷${times + 1}=${x}（棵）。`,
    `(${sum}${undo}${rest})÷(${times}+1)`,
  );
};

export function sumTimesTopic(): TopicTemplate {
  return fromScenarios(3, {
    1: [sumTimesShelf, sumTimesOrchard, sumTimesRectangle],
    2: [sumTimesShelf, sumTimesOrchard, sumTimesRectangle],
    3: [sumTimesShelf, sumTimesRectangle, sumTimesOffset],
  });
}

function diffTimesAnswer(rng: Rng, prompt: string, pair: Pair, x: number, times: number) {
  const diff = x * (times - 1);
  const askBig = rng() < 0.5;
  return solved(
    `${prompt}${askBig ? pair.big : pair.small}有多少${pair.unit}？`,
    askBig ? x * times : x,
    `把${pair.small}看作1份，${pair.big}就是${times}份，相差 ${times}-1=${times - 1} 份。\n1份：${diff}÷${times - 1}=${x}（${pair.unit}）${askBig ? `；${pair.big}：${x}×${times}=${x * times}（${pair.unit}）` : ''}。`,
    askBig ? `${diff}÷(${times}-1)×${times}` : `${diff}÷(${times}-1)`,
  );
}

const diffTimesShelf: Scenario = (rng, difficulty) => {
  const [a, b] = pickTwoNames(rng);
  const x = within(rng, UNIT, difficulty);
  const times = within(rng, TIMES, difficulty);
  return diffTimesAnswer(
    rng,
    `${a}的书的本数是${b}的${times}倍，${a}比${b}多${x * (times - 1)}本。`,
    { big: a, small: b, unit: '本' },
    x,
    times,
  );
};

const diffTimesFarm: Scenario = (rng, difficulty) => {
  const x = within(rng, UNIT, difficulty);
  const times = within(rng, TIMES, difficulty);
  return diffTimesAnswer(
    rng,
    `养鸡场里母鸡的只数是公鸡的${times}倍，母鸡比公鸡多${x * (times - 1)}只。`,
    { big: '母鸡', small: '公鸡', unit: '只' },
    x,
    times,
  );
};

const PARENT_TIMES = [
  [3, 11],
  [3, 12],
  [3, 13],
  [4, 8],
  [4, 9],
  [4, 10],
  [5, 7],
  [5, 8],
] as const;

const diffTimesAge: Scenario = (rng) => {
  const [child] = pickTwoNames(rng);
  const [times, age] = pick(rng, PARENT_TIMES);
  const gap = age * (times - 1);
  const askParent = rng() < 0.5;
  return solved(
    `爸爸今年的年龄是${child}的${times}倍，爸爸比${child}大${gap}岁。今年${askParent ? '爸爸' : child}多少岁？`,
    askParent ? age * times : age,
    `把${child}的年龄看作1份，爸爸是${times}份，相差 ${times - 1} 份：${gap}÷${times - 1}=${age}（岁）${askParent ? `；爸爸：${age}×${times}=${age * times}（岁）` : ''}。`,
    askParent ? `${gap}÷(${times}-1)×${times}` : `${gap}÷(${times}-1)`,
  );
};

const diffTimesRope: Scenario = (rng, difficulty) => {
  const x = within(rng, UNIT, difficulty);
  const times = within(rng, TIMES, difficulty);
  const diff = x * (times - 1);
  const askLong = rng() < 0.5;
  return solved(
    `红绳的长度是蓝绳的${times}倍，红绳比蓝绳长${diff}米。${askLong ? '红绳' : '蓝绳'}长多少米？`,
    askLong ? x * times : x,
    `蓝绳看作1份，红绳是${times}份，相差 ${times - 1} 份：蓝绳=${diff}÷${times - 1}=${x}（米）${askLong ? `，红绳=${x}×${times}=${x * times}（米）` : ''}。`,
    askLong ? `${diff}÷(${times}-1)×${times}` : `${diff}÷(${times}-1)`,
  );
};

const diffTimesOffset: Scenario = (rng, difficulty) => {
  const x = within(rng, UNIT, difficulty);
  const times = within(rng, TIMES, difficulty);
  const rest = randInt(rng, 2, x - 2);
  const more = rng() < 0.5;
  const diff = x * (times - 1) + (more ? rest : -rest);
  const undo = more ? '-' : '+';
  return solved(
    `学校图书角里，故事书的本数比科技书的${times}倍${more ? '多' : '少'}${rest}本，故事书比科技书多${diff}本。科技书有多少本？`,
    x,
    `把科技书看作1份。${more ? `相差的本数去掉多出的 ${rest} 本` : `相差的本数补上少的 ${rest} 本`}，正好是 ${times - 1} 份：(${diff}${undo}${rest})÷${times - 1}=${x}（本）。`,
    `(${diff}${undo}${rest})÷(${times}-1)`,
  );
};

export function diffTimesTopic(): TopicTemplate {
  return fromScenarios(3, {
    1: [diffTimesShelf, diffTimesFarm, diffTimesAge],
    2: [diffTimesShelf, diffTimesFarm, diffTimesAge, diffTimesRope],
    3: [diffTimesShelf, diffTimesRope, diffTimesOffset],
  });
}
