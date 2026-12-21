import { describe, expect, it } from 'vitest';
import type { GradedHomeworkItem } from '../llm/types.js';
import { reconcileMathItems } from './reconcile.js';

function item(overrides: Partial<GradedHomeworkItem>): GradedHomeworkItem {
  return {
    questionType: 'oral-calc',
    prompt: '8+5=□',
    studentAnswer: '13',
    expectedAnswer: '13',
    isCorrect: true,
    ...overrides,
  };
}

describe('reconcileMathItems', () => {
  it('keeps items where program and LLM agree', () => {
    const items = [item({}), item({ studentAnswer: '12', isCorrect: false })];
    const { items: out, overrides } = reconcileMathItems(items);
    expect(out).toEqual(items);
    expect(overrides).toEqual([]);
  });

  it('program overrides an LLM that marked a wrong answer correct', () => {
    const { items: out, overrides } = reconcileMathItems([
      item({ studentAnswer: '12', expectedAnswer: '12', isCorrect: true }),
    ]);
    expect(out[0]).toMatchObject({ isCorrect: false, expectedAnswer: '13' });
    expect(overrides).toEqual([
      { index: 0, prompt: '8+5=□', llmCorrect: true, programCorrect: false, expected: 13 },
    ]);
  });

  it('reconciles remainder division and writes the answer as 商……余数', () => {
    const { items: out, overrides } = reconcileMathItems([
      item({ prompt: '17÷5=□……□', studentAnswer: '3……3', expectedAnswer: '3……3', isCorrect: true }),
    ]);
    expect(out[0]).toMatchObject({ isCorrect: false, expectedAnswer: '3……2' });
    expect(overrides[0]?.expected).toEqual({ quotient: 3, remainder: 2 });
  });

  it('program overrides an LLM that marked a right answer wrong', () => {
    const { items: out } = reconcileMathItems([
      item({ expectedAnswer: '待家长确认', isCorrect: false }),
    ]);
    expect(out[0]).toMatchObject({ isCorrect: true, expectedAnswer: '13' });
  });

  it('leaves unparseable prompts and unreadable answers to the LLM', () => {
    const items = [
      item({ prompt: '小明有8个苹果，又买了5个，一共几个？', studentAnswer: '14', isCorrect: true }),
      item({ studentAnswer: '看不清', isCorrect: false }),
    ];
    const { items: out, overrides } = reconcileMathItems(items);
    expect(out).toEqual(items);
    expect(overrides).toEqual([]);
  });

  it('does not mutate its input', () => {
    const items = [item({ studentAnswer: '12', isCorrect: true })];
    reconcileMathItems(items);
    expect(items[0]!.isCorrect).toBe(true);
  });
});
