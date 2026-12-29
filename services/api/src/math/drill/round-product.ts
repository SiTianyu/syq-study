import type { DrillStep } from '@syq/shared';
import { maybeSwap, operands, type FactSpec, type QuestionBody, type Random } from './fact.js';

/** 25 or 50 is the anchor; the other factor counts how many of it there are. */
function split(factKey: string): { base: number; count: number } {
  const [a, b] = operands(factKey);
  return b === 25 || b === 50 ? { base: b, count: a } : { base: a, count: b };
}

function productSteps(base: number, count: number): DrillStep[] {
  const unit = base === 25 ? 4 : 2;
  if (count < unit) return [{ equation: `${base}+${base}=${base * count}`, note: `${count} 个 ${base}` }];
  const first = { equation: `${base}×${unit}=100`, note: `${unit} 个 ${base} 是 100` };
  if (count === unit) return [first];
  const times = count / unit;
  return [first, { equation: `100×${times}=${100 * times}`, note: `${count} 个里有 ${times} 个 ${unit}` }];
}

function productHint(base: number, count: number): string {
  const unit = base === 25 ? 4 : 2;
  if (count <= unit) return `把 ${count} 个 ${base} 加起来`;
  return `先凑 100：${unit} 个 ${base} 是 100，${count} 里有几个 ${unit}？`;
}

export function roundProductQuestion(spec: FactSpec, random: Random): QuestionBody {
  if (spec.factKey.includes('/')) {
    const [dividend, divisor] = operands(spec.factKey);
    const quotient = dividend / divisor;
    return {
      prompt: `${dividend}÷${divisor}=□`,
      answer: quotient,
      steps: [
        { equation: `${divisor}×${quotient}=${dividend}`, note: '想乘法' },
        { equation: `${dividend}÷${divisor}=${quotient}` },
      ],
      hint: `想乘法：${divisor}×□=${dividend}`,
    };
  }

  const { base, count } = split(spec.factKey);
  const product = base * count;
  const [x, y] = maybeSwap(count, base, random);
  if (spec.form === 'missing-factor') {
    const blankFirst = random() >= 0.5;
    return {
      prompt: blankFirst ? `□×${x}=${product}` : `${x}×□=${product}`,
      answer: y,
      steps: [...productSteps(base, count), { equation: `□=${y}` }],
      hint: `想一想：几个 ${x} 是 ${product}？`,
    };
  }
  return {
    prompt: `${x}×${y}=□`,
    answer: product,
    steps: productSteps(base, count),
    hint: productHint(base, count),
  };
}
