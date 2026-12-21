import { describe, expect, it } from 'vitest';
import { SimilarQuestionsSchema } from '../types.js';

describe('SimilarQuestionsSchema', () => {
  it('requires at least one question with a non-empty answer', () => {
    expect(SimilarQuestionsSchema.safeParse({ questions: [] }).success).toBe(false);
    expect(
      SimilarQuestionsSchema.safeParse({
        questions: [{ questionType: 'oral-calc', prompt: '1+1=□', expectedAnswer: '', difficulty: 1 }],
      }).success,
    ).toBe(false);
  });

  it.each([
    ['kept', '(20-1)×5=□', '(20-1)×5=□'],
    ['null becomes absent', null, undefined],
    ['junk becomes absent', 42, undefined],
  ])('equation: %s', (_name, equation, want) => {
    const q = SimilarQuestionsSchema.parse({
      questions: [{ questionType: 'x', prompt: 'p', expectedAnswer: 'a', difficulty: 1, equation }],
    }).questions[0]!;
    expect(q.equation).toBe(want);
  });

  it('coerces and clamps difficulty into 1-3', () => {
    const q = (difficulty: unknown) =>
      SimilarQuestionsSchema.parse({
        questions: [{ questionType: 'x', prompt: 'p', expectedAnswer: 'a', difficulty }],
      }).questions[0]!.difficulty;
    expect([q('2'), q(0), q(9)]).toEqual([2, 1, 3]);
  });
});
