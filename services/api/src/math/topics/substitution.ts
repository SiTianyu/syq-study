import { pick, randInt, type Rng } from './random.js';
import { fromScenarios, type GeneratedQuestion, type Scenario, type TopicTemplate } from './types.js';

interface Thing {
  unit: string;
  name: string;
}

interface Theme {
  /** Ordered from the largest to the smallest. */
  things: readonly [Thing, Thing, Thing, Thing];
  same: string;
}

const THEMES: readonly Theme[] = [
  {
    things: [
      { unit: '个', name: '西瓜' },
      { unit: '个', name: '菠萝' },
      { unit: '个', name: '苹果' },
      { unit: '颗', name: '草莓' },
    ],
    same: '一样重',
  },
  {
    things: [
      { unit: '头', name: '牛' },
      { unit: '只', name: '羊' },
      { unit: '只', name: '鹅' },
      { unit: '只', name: '鸽子' },
    ],
    same: '一样重',
  },
  {
    things: [
      { unit: '个', name: '书包' },
      { unit: '本', name: '故事书' },
      { unit: '支', name: '钢笔' },
      { unit: '块', name: '橡皮' },
    ],
    same: '价钱相等',
  },
];

const amount = (n: number, t: Thing): string => `${n}${t.unit}${t.name}`;
const link = (theme: Theme, a: number, x: Thing, b: number, y: Thing): string =>
  `${amount(a, x)}和${amount(b, y)}${theme.same}`;

function solved(prompt: string, answer: number, solution: string, equation: string): GeneratedQuestion {
  return { prompt, expectedAnswer: String(answer), solution, equation: `${equation}=□` };
}

/** `links` steps down the theme: how many of the next thing each one is worth. */
function chain(rng: Rng, links: 2 | 3) {
  const theme = pick(rng, THEMES);
  const ratios = Array.from({ length: links }, () => randInt(rng, 2, 5));
  const things = theme.things.slice(0, links + 1);
  return {
    theme,
    ratios,
    first: things[0]!,
    last: things[links]!,
    facts: ratios.map((r, i) => link(theme, 1, things[i]!, r, things[i + 1]!)).join('，'),
    product: ratios.reduce((p, r) => p * r, 1),
    expression: ratios.join('×'),
  };
}

const forward =
  (links: 2 | 3, minCount: number, maxCount: number): Scenario =>
  (rng) => {
    const { theme, first, last, facts, product, expression } = chain(rng, links);
    const count = randInt(rng, minCount, maxCount);
    const answer = count * product;
    return solved(
      `${facts}。那么，${amount(count, first)}和多少${last.unit}${last.name}${theme.same}？`,
      answer,
      `一步一步代换：${amount(1, first)}相当于 ${expression}=${product}（${last.unit}${last.name}）。${count > 1 ? `\n${count}×${product}=${answer}（${last.unit}）` : ''}`,
      `${count}×${expression}`,
    );
  };

const backward =
  (links: 2 | 3): Scenario =>
  (rng) => {
    const { theme, first, last, facts, product, expression } = chain(rng, links);
    const count = randInt(rng, 2, 6);
    return solved(
      `${facts}。那么，${amount(count * product, last)}和多少${first.unit}${first.name}${theme.same}？`,
      count,
      `${amount(1, first)}相当于 ${expression}=${product}（${last.unit}${last.name}）。\n${count * product}÷${product}=${count}（${first.unit}）`,
      `${count * product}÷(${expression})`,
    );
  };

const byGroups =
  (minCount: number, maxCount: number): Scenario =>
  (rng) => {
    const theme = pick(rng, THEMES);
    const [a, b, c] = theme.things;
    const group = randInt(rng, 2, 4);
    const perOne = randInt(rng, 2, 5);
    const groups = randInt(rng, 2, 4);
    const count = randInt(rng, minCount, maxCount);
    const middle = group * groups;
    const answer = count * groups * group * perOne;
    return solved(
      `${link(theme, 1, a, middle, b)}，${link(theme, group, b, group * perOne, c)}。那么，${amount(count, a)}和多少${c.unit}${c.name}${theme.same}？`,
      answer,
      `先求1${b.unit}${b.name}：${group * perOne}÷${group}=${perOne}（${c.unit}${c.name}）。\n${amount(count, a)}相当于 ${count}×${middle}=${count * middle}（${b.unit}${b.name}），也就是 ${count * middle}×${perOne}=${answer}（${c.unit}${c.name}）。`,
      `${count}×${middle}×(${group * perOne}÷${group})`,
    );
  };

export function substitutionTopic(): TopicTemplate {
  return fromScenarios(3, {
    1: [forward(2, 1, 1), forward(2, 2, 3), backward(2)],
    2: [forward(2, 2, 6), backward(2), byGroups(1, 1)],
    3: [forward(3, 1, 3), backward(3), byGroups(2, 3)],
  });
}
