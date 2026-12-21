import { describe, expect, it } from 'vitest';
import { checkArithmetic, formatExpected, verifyEquation } from './arithmetic.js';

describe('checkArithmetic', () => {
  const cases: Array<{ name: string; input: string; answer?: string; want: ReturnType<typeof checkArithmetic> }> = [
    { name: 'trailing blank, right answer', input: '8+5=□', answer: '13', want: { parsed: true, expected: 13, correct: true } },
    { name: 'trailing blank, wrong answer', input: '8+5=□', answer: '12', want: { parsed: true, expected: 13, correct: false } },
    { name: 'no answer given', input: '8+5=□', want: { parsed: true, expected: 13 } },
    { name: 'empty right side is implicit blank', input: '8+5=', answer: '13', want: { parsed: true, expected: 13, correct: true } },
    { name: 'empty left side is implicit blank', input: '=8+5', answer: '13', want: { parsed: true, expected: 13, correct: true } },
    { name: 'blank as subtrahend', input: '15-□=7', answer: '8', want: { parsed: true, expected: 8, correct: true } },
    { name: 'blank as minuend', input: '□-7=8', answer: '15', want: { parsed: true, expected: 15, correct: true } },
    { name: 'blank as addend', input: '□+9=17', answer: '8', want: { parsed: true, expected: 8, correct: true } },
    { name: 'blank on right side', input: '13=□+5', answer: '8', want: { parsed: true, expected: 8, correct: true } },
    { name: 'multiplication', input: '3×4=□', answer: '12', want: { parsed: true, expected: 12, correct: true } },
    { name: 'blank multiplier', input: '3×□=12', answer: '4', want: { parsed: true, expected: 4, correct: true } },
    { name: 'division', input: '12÷3=□', answer: '4', want: { parsed: true, expected: 4, correct: true } },
    { name: 'blank dividend', input: '□÷3=4', answer: '12', want: { parsed: true, expected: 12, correct: true } },
    { name: 'blank divisor', input: '12÷□=4', answer: '3', want: { parsed: true, expected: 3, correct: true } },
    { name: 'precedence', input: '2+3×4=□', answer: '14', want: { parsed: true, expected: 14, correct: true } },
    { name: 'parentheses', input: '(2+3)×4=□', answer: '20', want: { parsed: true, expected: 20, correct: true } },
    { name: 'blank inside parentheses', input: '(□+3)×4=20', answer: '2', want: { parsed: true, expected: 2, correct: true } },
    { name: 'full-width everything', input: '８＋５＝□', answer: '１３', want: { parsed: true, expected: 13, correct: true } },
    { name: 'ASCII operators and x', input: '3x4=_', answer: '12', want: { parsed: true, expected: 12, correct: true } },
    { name: 'ASCII * and /', input: '12/3=□ ', answer: '4', want: { parsed: true, expected: 4, correct: true } },
    { name: 'unicode minus', input: '15−□=7', answer: '8', want: { parsed: true, expected: 8, correct: true } },
    { name: 'empty parens are a blank', input: '8+5=( )', answer: '13', want: { parsed: true, expected: 13, correct: true } },
    { name: 'full-width empty parens', input: '8+（  ）=13', answer: '5', want: { parsed: true, expected: 5, correct: true } },
    { name: 'underscore run is one blank', input: '8+5=___', answer: '13', want: { parsed: true, expected: 13, correct: true } },
    { name: 'complete true statement', input: '8+5=13', want: { parsed: true, expected: 13, correct: true } },
    { name: 'complete false statement', input: '8+5=12', want: { parsed: true, expected: 13, correct: false } },
    { name: 'complete statement judged by answer', input: '8+5=13', answer: '12', want: { parsed: true, expected: 13, correct: false } },
    { name: 'unreadable answer gives no verdict', input: '8+5=□', answer: '看不清', want: { parsed: true, expected: 13 } },
    { name: 'empty answer gives no verdict', input: '8+5=□', answer: '', want: { parsed: true, expected: 13 } },
    { name: 'answer with unit gives no verdict', input: '8+5=□', answer: '13个', want: { parsed: true, expected: 13 } },
    { name: 'zero answer', input: '5-5=□', answer: '0', want: { parsed: true, expected: 0, correct: true } },

    { name: 'remainder, ……', input: '17÷5=□……□', answer: '3……2', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: true } },
    { name: 'remainder, 余', input: '17÷5=□……□', answer: '3余2', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: true } },
    { name: 'remainder, comma', input: '17÷5=□……□', answer: '3,2', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: true } },
    { name: 'remainder, full-width comma', input: '17÷5=□……□', answer: '3，2', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: true } },
    { name: 'remainder, three dots', input: '17÷5=□...□', answer: '3...2', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: true } },
    { name: 'remainder, wrong remainder', input: '17÷5=□……□', answer: '3……3', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: false } },
    { name: 'remainder, wrong quotient', input: '17÷5=□……□', answer: '2……7', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: false } },
    { name: 'remainder, no answer', input: '17÷5=□……□', want: { parsed: true, expected: { quotient: 3, remainder: 2 } } },
    { name: 'remainder, quotient only is no verdict', input: '17÷5=□……□', answer: '3', want: { parsed: true, expected: { quotient: 3, remainder: 2 } } },
    { name: 'remainder, zero remainder', input: '15÷5=□……□', answer: '3……0', want: { parsed: true, expected: { quotient: 3, remainder: 0 }, correct: true } },
    { name: 'remainder, written true statement', input: '17÷5=3……2', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: true } },
    { name: 'remainder, written false statement', input: '17÷5=3……3', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: false } },
    { name: 'remainder, full-width digits', input: '１７÷５＝□……□', answer: '３余２', want: { parsed: true, expected: { quotient: 3, remainder: 2 }, correct: true } },
    { name: 'remainder, divide by zero', input: '5÷0=□……□', want: null },
    { name: 'remainder marker on a non-division', input: '5+3=□……□', want: null },
    { name: 'non-exact division', input: '7÷2=□', want: null },
    { name: 'non-exact division inverted', input: '□÷2=3.5', want: null },
    { name: 'blank divisor not exact', input: '7÷□=2', want: null },
    { name: 'division by zero', input: '5÷0=□', want: null },
    { name: 'negative result', input: '3-5=□', want: null },
    { name: 'blank would be negative', input: '□+5=3', want: null },
    { name: 'two blanks', input: '□+□=10', want: null },
    { name: 'no equals sign', input: '8+5', want: null },
    { name: 'two equals signs', input: '8+5=13=13', want: null },
    { name: 'comparison', input: '6+7○14', want: null },
    { name: 'word problem', input: '小明有8个苹果，又买了5个，一共有几个？', want: null },
    { name: 'decimal', input: '1.5+2=□', want: null },
    { name: 'unbalanced parentheses', input: '(2+3=□', want: null },
    { name: 'dangling operator', input: '8+=□', want: null },
    { name: 'empty string', input: '', want: null },
    { name: 'oversized number', input: '1234567890+1=□', want: null },
  ];

  it.each(cases)('$name', ({ input, answer, want }) => {
    expect(checkArithmetic(input, answer)).toEqual(want);
  });
});

describe('formatExpected', () => {
  it.each([
    [13, '13'],
    [0, '0'],
    [{ quotient: 3, remainder: 2 }, '3……2'],
  ])('%j → %s', (input, want) => {
    expect(formatExpected(input)).toBe(want);
  });
});

describe('verifyEquation', () => {
  it.each([
    ['equation matches answer', '(20-1)×5=□', '95', 'match'],
    ['equation disagrees with answer', '(20-1)×5=□', '100', 'mismatch'],
    ['trailing unit is ignored', '(20-1)×5=□', '95棵', 'match'],
    ['remainder equation matches', '17÷5=□……□', '3……2', 'match'],
    ['remainder equation mismatches', '17÷5=□……□', '3……1', 'mismatch'],
    ['remainder answer in 余 form', '17÷5=□……□', '3余2', 'match'],
    ['unsolvable fraction: unknown', '8÷3=□', '3', 'unknown'],
    ['equation with words: unknown', '总数=每份×份数', '12', 'unknown'],
    ['empty equation: unknown', '', '12', 'unknown'],
    ['answer is prose: unknown', '(20-1)×5=□', '见解析', 'unknown'],
    ['empty answer: unknown', '(20-1)×5=□', '', 'unknown'],
  ])('%s', (_name, equation, answer, want) => {
    expect(verifyEquation(equation, answer)).toBe(want);
  });
});
