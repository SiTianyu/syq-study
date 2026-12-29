import type { DrillForm, DrillSkill } from '@syq/shared';
import { productKey, quotientKey, type FactSpec } from './fact.js';

export interface DrillLevel {
  id: string;
  tier: number;
  tierName: string;
  name: string;
  isExtension: boolean;
  /** Each group is asked consecutively (乘除配对 keeps a × with its ÷). */
  pool: FactSpec[][];
  lesson: { text: string; example: FactSpec; practice: FactSpec };
}

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const spec = (skill: DrillSkill, factKey: string, form: DrillForm = 'result'): FactSpec => ({
  skill,
  factKey,
  form,
});

const singles = (specs: FactSpec[]): FactSpec[][] => specs.map((s) => [s]);

function tableSpecs(tables: number[], forms: DrillForm[]): FactSpec[] {
  const keys = new Set(tables.flatMap((a) => range(2, 9).map((b) => productKey(a, b))));
  return [...keys].flatMap((key) => forms.map((form) => spec('times-table', key, form)));
}

const divisionSpecs = (divisors: number[], forms: DrillForm[]): FactSpec[] =>
  divisors.flatMap((d) =>
    range(2, 9).flatMap((q) => forms.map((form) => spec('table-division', quotientKey(d * q, d), form))),
  );

function roundSpecs(products: Array<[number, number]>, kinds: Array<DrillForm | 'inverse'>): FactSpec[] {
  return products.flatMap(([base, count]) =>
    kinds.flatMap((kind) =>
      kind === 'inverse'
        ? [base, count].map((d) => spec('round-product', quotientKey(base * count, d)))
        : [spec('round-product', productKey(base, count), kind)],
    ),
  );
}

function splitSpecs(wholes: number[], factors: number[], keep: (ones: number, tens: number, by: number) => boolean) {
  return wholes.flatMap((whole) =>
    factors
      .filter((by) => whole % 10 !== 0 && keep(whole % 10, Math.floor(whole / 10), by))
      .map((by) => spec('split-multiply', productKey(whole, by))),
  );
}

const FIFTIES: Array<[number, number]> = [2, 4, 6, 8].map((n) => [50, n]);

const tableLesson = (a: number, b: number): DrillLevel['lesson'] => ({
  text: '乘法就是几个相同的数相加。记住口诀，一下子就能算出来！',
  example: spec('times-table', productKey(a, b)),
  practice: spec('times-table', productKey(a, b + 1)),
});

const TIERS: Array<{ tierName: string; isExtension: boolean; levels: Array<Pick<DrillLevel, 'name' | 'pool' | 'lesson'>> }> = [
  {
    tierName: '口诀新手',
    isExtension: false,
    levels: [
      { name: '2 和 5 的口诀', pool: singles(tableSpecs([2, 5], ['result'])), lesson: tableLesson(5, 3) },
      { name: '3 和 4 的口诀', pool: singles(tableSpecs([3, 4], ['result'])), lesson: tableLesson(3, 4) },
      { name: '6 和 7 的口诀', pool: singles(tableSpecs([6, 7], ['result'])), lesson: tableLesson(6, 7) },
      { name: '8 和 9 的口诀', pool: singles(tableSpecs([8, 9], ['result'])), lesson: tableLesson(8, 6) },
      {
        name: '混合与填空',
        pool: singles(tableSpecs(range(2, 9), ['result', 'missing-factor'])),
        lesson: {
          text: '看到 □ 不用怕，想一想哪句口诀能得出这个数。',
          example: spec('times-table', '6x8', 'missing-factor'),
          practice: spec('times-table', '4x7', 'missing-factor'),
        },
      },
    ],
  },
  {
    tierName: '计算达人',
    isExtension: false,
    levels: [
      {
        name: '除法（2～5）',
        pool: singles(divisionSpecs(range(2, 5), ['result'])),
        lesson: {
          text: '做除法，想乘法：除数乘几等于被除数？',
          example: spec('table-division', '12/3'),
          practice: spec('table-division', '20/4'),
        },
      },
      {
        name: '除法（6～9）',
        pool: singles(divisionSpecs(range(6, 9), ['result'])),
        lesson: {
          text: '数变大了，方法不变：想乘法口诀。',
          example: spec('table-division', '48/6'),
          practice: spec('table-division', '56/7'),
        },
      },
      {
        name: '缺数填空',
        pool: singles(divisionSpecs(range(2, 9), ['missing-divisor', 'missing-dividend'])),
        lesson: {
          text: '除法里缺了一个数，用乘法就能找回来。',
          example: spec('table-division', '56/7', 'missing-divisor'),
          practice: spec('table-division', '42/6', 'missing-dividend'),
        },
      },
      {
        name: '乘除配对',
        pool: range(2, 9).flatMap((a) =>
          range(2, 9).map((b) => [
            spec('times-table', productKey(a, b)),
            spec('table-division', quotientKey(a * b, a)),
          ]),
        ),
        lesson: {
          text: '乘法和除法是好朋友，会一个就会另一个。',
          example: spec('times-table', '6x8'),
          practice: spec('table-division', '48/6'),
        },
      },
    ],
  },
  {
    tierName: '凑整高手',
    isExtension: false,
    levels: [
      {
        name: '50 的好朋友',
        pool: singles(roundSpecs(FIFTIES, ['result', 'missing-factor'])),
        lesson: {
          text: '2 个 50 正好是 100。有几对，就有几个 100。',
          example: spec('round-product', '6x50'),
          practice: spec('round-product', '4x50'),
        },
      },
      {
        name: '25×4 凑整百',
        pool: singles(roundSpecs([[25, 2], [25, 4]], ['result', 'missing-factor'])),
        lesson: {
          text: '4 个 25 正好是 100。记住这对好朋友！',
          example: spec('round-product', '4x25'),
          practice: spec('round-product', '2x25'),
        },
      },
      {
        name: '25×8',
        pool: singles(roundSpecs([[25, 4], [25, 8]], ['result', 'missing-factor'])),
        lesson: {
          text: '8 个 25 里有 2 个“4 个 25”，就是 2 个 100。',
          example: spec('round-product', '8x25'),
          practice: spec('round-product', '4x25'),
        },
      },
      {
        name: '凑整反过来',
        pool: singles(roundSpecs([[25, 2], [25, 4], [25, 8], ...FIFTIES], ['missing-factor', 'inverse'])),
        lesson: {
          text: '知道 25×4=100，就知道 100÷4=25。',
          example: spec('round-product', '100/4'),
          practice: spec('round-product', '200/25'),
        },
      },
    ],
  },
  {
    tierName: '巧算专家',
    isExtension: true,
    levels: [
      {
        name: '拆一拆（不进位）',
        pool: singles(
          splitSpecs(range(11, 44), range(2, 4), (ones, tens, by) => ones <= 4 && ones * by < 10 && tens * by < 10),
        ),
        lesson: {
          text: '两位数拆成整十和个位，分开乘，再合起来。',
          example: spec('split-multiply', '3x23'),
          practice: spec('split-multiply', '2x34'),
        },
      },
      {
        name: '拆一拆（26×4）',
        pool: singles(splitSpecs(range(13, 39), [3, 4], (ones, _tens, by) => ones * by >= 10)),
        lesson: {
          text: '先算整十，再算个位，最后加起来。加的时候别忘了进位。',
          example: spec('split-multiply', '4x26'),
          practice: spec('split-multiply', '4x27'),
        },
      },
      {
        name: '乘 5（48×5）',
        pool: singles(splitSpecs(range(12, 89), [5], () => true)),
        lesson: {
          text: '乘 5 也可以拆开算：整十乘 5，个位乘 5，再合起来。',
          example: spec('split-multiply', '5x48'),
          practice: spec('split-multiply', '5x36'),
        },
      },
    ],
  },
];

export const DRILL_LEVELS: readonly DrillLevel[] = TIERS.flatMap(({ tierName, isExtension, levels }, t) =>
  levels.map((level, i) => ({ ...level, id: `L${t + 1}-${i + 1}`, tier: t + 1, tierName, isExtension })),
);

export const findLevel = (id: string): DrillLevel | undefined => DRILL_LEVELS.find((l) => l.id === id);
