import type { MathDifficulty, MathGrade } from '@syq/shared';
import { CHILD_NAMES, pick, randInt, type Rng } from './random.js';
import { fromScenarios, type GeneratedQuestion, type Scenario, type TopicTemplate } from './types.js';

const LETTERS = 'ABCDEFGHIJKLMN';

type Range = [number, number];
type Ranges = Record<MathDifficulty, Range>;

const range = (rng: Rng, ranges: Ranges, difficulty: MathDifficulty): number =>
  randInt(rng, ...ranges[difficulty]);

/** n + (n-1) + … + 1 */
function countdown(n: number): { text: string; total: number } {
  const terms = Array.from({ length: n }, (_, i) => n - i);
  return { text: terms.join('+'), total: (n * (n + 1)) / 2 };
}

function counted(prompt: string, how: string, n: number, unit: string): GeneratedQuestion {
  const { text, total } = countdown(n);
  return {
    prompt,
    expectedAnswer: String(total),
    solution: `${how}\n${text}=${total}（${unit}）`,
    equation: `${text}=□`,
  };
}

const segments: Scenario = (rng, difficulty) => {
  const n = range(rng, { 1: [3, 6], 2: [5, 8], 3: [7, 11] }, difficulty);
  const points = [...LETTERS.slice(0, n)].join('、');
  return counted(
    `${pick(rng, CHILD_NAMES)}在一条直线上依次点了 ${points} 这${n}个点。以其中任意两个点作端点，一共能数出多少条线段？`,
    `按左端点分类数：以第1个点为左端点的有 ${n - 1} 条，以第2个点为左端点的有 ${n - 2} 条，依次少1条。`,
    n - 1,
    '条',
  );
};

const rectangles: Scenario = (rng, difficulty) => {
  const n = range(rng, { 1: [3, 6], 2: [5, 8], 3: [7, 11] }, difficulty);
  return counted(
    `${pick(rng, CHILD_NAMES)}把${n}个一样大的小正方形从左到右排成一排，紧挨着拼成一个长条。图中一共能数出多少个长方形？（正方形也算长方形）`,
    `按长方形由几个小正方形拼成分类数：由1个拼成的有 ${n} 个，由2个拼成的有 ${n - 1} 个……由${n}个拼成的有 1 个。`,
    n,
    '个',
  );
};

const angles: Scenario = (rng, difficulty) => {
  const n = range(rng, { 1: [3, 5], 2: [4, 7], 3: [6, 9] }, difficulty);
  return counted(
    `${pick(rng, CHILD_NAMES)}从点O出发画了${n}条射线，它们像打开的扇子一样依次排开，最外面两条射线组成的角比平角小。图中一共能数出多少个角（只数比平角小的角）？`,
    `每两条射线组成一个角。第1条射线能和后面的射线组成 ${n - 1} 个角，第2条能新组成 ${n - 2} 个，依次少1个。`,
    n - 1,
    '个',
  );
};

const triangles: Scenario = (rng, difficulty) => {
  const n = range(rng, { 1: [1, 3], 2: [2, 5], 3: [4, 8] }, difficulty);
  return counted(
    `${pick(rng, CHILD_NAMES)}画了一个三角形ABC，在底边BC上点了${n}个点（不含B、C两点），再把顶点A分别和这${n}个点连起来。图中一共能数出多少个三角形？`,
    `底边BC上连同B、C共有 ${n + 2} 个点，底边上每一条线段都和顶点A组成一个三角形，所以数三角形就是数底边上的线段。`,
    n + 1,
    '个',
  );
};

const tickets: Scenario = (rng, difficulty) => {
  const n = range(rng, { 1: [3, 5], 2: [4, 8], 3: [7, 12] }, difficulty);
  return counted(
    `${pick(rng, CHILD_NAMES)}乘坐的火车从起点站开往终点站，连起点站和终点站在内一共有${n}个车站。只考虑这一个行驶方向，要准备多少种不同的车票？（上车站或下车站不同，就是不同的车票）`,
    `从第1站上车有 ${n - 1} 种到站，从第2站上车有 ${n - 2} 种，依次少1种。`,
    n - 1,
    '种',
  );
};

const squareGrid: Scenario = (rng) => {
  const rows = randInt(rng, 2, 4);
  const cols = randInt(rng, rows + 1, 7);
  const parts = Array.from({ length: rows }, (_, i) => ({
    side: i + 1,
    across: cols - i,
    down: rows - i,
  }));
  const total = parts.reduce((sum, p) => sum + p.across * p.down, 0);
  const expression = parts.map((p) => `${p.across}×${p.down}`).join('+');
  return {
    prompt: `${pick(rng, CHILD_NAMES)}用边长1厘米的小正方形拼成了一个长方形，一共${rows}行，每行${cols}个。沿着边数，图中一共能数出多少个正方形？（各种大小的正方形都要算）`,
    expectedAnswer: String(total),
    solution: `按边长分类数：${parts.map((p) => `边长${p.side}厘米的有 ${p.across}×${p.down}=${p.across * p.down} 个`).join('；')}。\n${expression}=${total}（个）`,
    equation: `${expression}=□`,
  };
};

export function countingTopic(grade: MathGrade): TopicTemplate {
  return fromScenarios(grade, {
    1: [segments, rectangles, angles],
    2: [segments, rectangles, angles, triangles, tickets],
    3: [triangles, tickets, squareGrid, segments],
  });
}
