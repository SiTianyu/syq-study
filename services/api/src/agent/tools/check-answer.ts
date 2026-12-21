import { z } from 'zod';
import type { Subject } from '@syq/shared';
import { checkArithmetic, formatExpected } from '../../math/arithmetic.js';
import { normalizePinyin } from '../../import/pinyin.js';
import type { AgentTool } from '../types.js';

export type Verdict = 'correct' | 'incorrect' | 'undetermined';

export interface CheckResult {
  verdict: Verdict;
  /** Present when the program could work out the right answer itself. */
  expected?: string;
}

const LATIN = /^[\p{Script=Latin}\d\s]+$/u;

/** NFKC, drop whitespace and punctuation so "春 天。" equals "春天". */
function normalizeText(s: string): string {
  return s.normalize('NFKC').replace(/[\s\p{P}]/gu, '').toLowerCase();
}

function textEqual(a: string, b: string): boolean {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (na === nb) return true;
  // Pinyin may come as "chun1" or "chūn"; reuse the import normalization.
  const pa = a.normalize('NFKC');
  const pb = b.normalize('NFKC');
  return LATIN.test(pa) && LATIN.test(pb) && normalizePinyin(pa) === normalizePinyin(pb);
}

/**
 * Deterministic answer check. `expected` is the reference when the prompt is
 * not arithmetic the program can solve; without either, the verdict is
 * 'undetermined' — never a guess.
 */
export function checkAnswer(input: {
  subject: Subject;
  prompt: string;
  answer: string;
  expected?: string | undefined;
}): CheckResult {
  if (input.subject === 'math') {
    const arith = checkArithmetic(input.prompt, input.answer);
    if (arith?.correct !== undefined) {
      return { verdict: arith.correct ? 'correct' : 'incorrect', expected: formatExpected(arith.expected) };
    }
  }
  if (input.expected) {
    return { verdict: textEqual(input.answer, input.expected) ? 'correct' : 'incorrect' };
  }
  return { verdict: 'undetermined' };
}

const Args = z.object({
  answer: z.string().describe('要核对的作答内容（孩子写的答案，或你想验证的答案）'),
  prompt: z.string().optional().describe('题干；省略时用这道错题的题干'),
  expected: z.string().optional().describe('参考答案；省略时用这道错题的参考答案'),
});

export const checkAnswerTool: AgentTool<z.infer<typeof Args>> = {
  name: 'check_answer',
  description:
    '由程序判定一个答案是否正确。数学算式会被精确计算；语文做规范化后与参考答案比较。无法判定时返回 undetermined。',
  parameters: Args,
  run(ctx, args) {
    const w = ctx.wrongRecord;
    const sameQuestion = args.prompt === undefined;
    const result = checkAnswer({
      subject: w.subject,
      prompt: args.prompt ?? w.prompt,
      answer: args.answer,
      // A different prompt must not be judged against this record's reference answer.
      expected: args.expected ?? (sameQuestion ? w.expectedAnswer : undefined),
    });
    return { type: 'ok', content: JSON.stringify(result) };
  },
};
