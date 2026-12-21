import type { GradedHomeworkItem } from '../llm/types.js';
import { checkArithmetic, formatExpected, type ArithmeticCheck } from './arithmetic.js';

export interface MathOverride {
  index: number;
  prompt: string;
  llmCorrect: boolean;
  programCorrect: boolean;
  expected: ArithmeticCheck['expected'];
}

/**
 * "AI understands, program verifies": where a prompt is a parseable equation and
 * the program disagrees with the LLM's verdict, the program wins. Items the
 * parser cannot fully read are passed through untouched.
 */
export function reconcileMathItems(items: GradedHomeworkItem[]): {
  items: GradedHomeworkItem[];
  overrides: MathOverride[];
} {
  const overrides: MathOverride[] = [];
  const reconciled = items.map((item, index) => {
    const check = checkArithmetic(item.prompt, item.studentAnswer);
    if (!check || check.correct === undefined || check.correct === item.isCorrect) return item;
    overrides.push({
      index,
      prompt: item.prompt,
      llmCorrect: item.isCorrect,
      programCorrect: check.correct,
      expected: check.expected,
    });
    return { ...item, isCorrect: check.correct, expectedAnswer: formatExpected(check.expected) };
  });
  return { items: reconciled, overrides };
}
