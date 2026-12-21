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

  it('coerces and clamps difficulty into 1-3', () => {
    const q = (difficulty: unknown) =>
      SimilarQuestionsSchema.parse({
        questions: [{ questionType: 'x', prompt: 'p', expectedAnswer: 'a', difficulty }],
      }).questions[0]!.difficulty;
    expect([q('2'), q(0), q(9)]).toEqual([2, 1, 3]);
  });
});
