import type { DrillErrorType, DrillQuestion } from '@syq/shared';
import { operands } from './fact.js';
import { splitParts } from './split-multiply.js';

/** Best guess from the final answer alone; the child's working is never seen. */
export function classifyError(question: DrillQuestion, given: number | null): DrillErrorType {
  if (given === null) return 'skipped';
  const { factKey, form, skill, answer } = question;
  const [a, b] = operands(factKey);
  const isProduct = form === 'result' && factKey.includes('x');

  if (skill === 'split-multiply') {
    const { tens, ones, by } = splitParts(factKey);
    if (given === tens * by || given === ones * by) return 'split-partial';
    if (Math.abs(given - answer) === 10) return 'addition-slip';
  }
  if (isProduct && given === a + b) return 'added-instead';
  if (skill === 'times-table' && isProduct) {
    const neighbors = [(a - 1) * b, (a + 1) * b, a * (b - 1), a * (b + 1)];
    return neighbors.includes(given) ? 'neighbor-fact' : 'other';
  }
  const offByOne = skill === 'times-table' || skill === 'table-division';
  return offByOne && Math.abs(given - answer) === 1 ? 'neighbor-fact' : 'other';
}
