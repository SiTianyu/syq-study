import { maybeSwap, operands, type FactSpec, type QuestionBody, type Random } from './fact.js';

const DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

function chineseProduct(p: number): string {
  if (p < 10) return `得${DIGITS[p]}`;
  const tens = Math.floor(p / 10);
  const ones = p % 10 === 0 ? '' : DIGITS[p % 10]!;
  if (tens === 1) return ones ? `十${ones}` : '一十';
  return `${DIGITS[tens]}十${ones}`;
}

/** 口诀 such as 六八四十八, smaller factor first. */
export function rhyme(a: number, b: number): string {
  return `${DIGITS[Math.min(a, b)]}${DIGITS[Math.max(a, b)]}${chineseProduct(a * b)}`;
}

export function timesTableQuestion(spec: FactSpec, random: Random): QuestionBody {
  const [x, y] = maybeSwap(...operands(spec.factKey), random);
  const product = x * y;
  const full = { equation: `${x}×${y}=${product}`, note: `口诀：${rhyme(x, y)}` };

  if (spec.form === 'missing-factor') {
    const blankFirst = random() >= 0.5;
    return {
      prompt: blankFirst ? `□×${x}=${product}` : `${x}×□=${product}`,
      answer: y,
      steps: [full, { equation: `□=${y}` }],
      hint: `想一想：${x} 和几相乘得 ${product}？背一背 ${x} 的口诀`,
    };
  }
  return {
    prompt: `${x}×${y}=□`,
    answer: product,
    steps: [full],
    hint: `先想 ${x}×${y - 1}=${x * (y - 1)}，再加一个 ${x}`,
  };
}
