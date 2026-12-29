import { operands, type FactSpec, type QuestionBody } from './fact.js';

export function splitParts(factKey: string): { whole: number; tens: number; ones: number; by: number } {
  const [by, whole] = operands(factKey);
  const ones = whole % 10;
  return { whole, tens: whole - ones, ones, by };
}

export function splitMultiplyQuestion(spec: FactSpec): QuestionBody {
  const { whole, tens, ones, by } = splitParts(spec.factKey);
  return {
    prompt: `${whole}×${by}=□`,
    answer: whole * by,
    steps: [
      { equation: `${tens}×${by}=${tens * by}`, note: '先算整十' },
      { equation: `${ones}×${by}=${ones * by}`, note: '再算个位' },
      { equation: `${tens * by}+${ones * by}=${whole * by}`, note: '合起来' },
    ],
    hint: `把 ${whole} 拆成 ${tens} 和 ${ones}`,
  };
}
