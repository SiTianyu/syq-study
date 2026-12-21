import { describe, expect, it } from 'vitest';
import { buildSimilarPrompt, type SimilarPromptInput } from './similar.js';

const base: SimilarPromptInput = {
  grade: 1,
  term: 'first',
  subject: 'math',
  wrongRecord: { questionType: 'oral-calc', prompt: '8+5=□', givenAnswer: '12', expectedAnswer: '13' },
  knowledgePoint: { name: '20以内加减法', description: '进位加法' },
  count: 3,
};

describe('buildSimilarPrompt', () => {
  it('states grade, knowledge point, original question and count', () => {
    const p = buildSimilarPrompt(base);
    expect(p).toContain('1 年级 上册');
    expect(p).toContain('20以内加减法');
    expect(p).toContain('8+5=□');
    expect(p).toContain('恰好 3 道');
    expect(p).toContain('difficulty');
  });

  it('math asks for parseable expressions', () => {
    const p = buildSimilarPrompt(base);
    expect(p).toContain('数学老师');
    expect(p).toContain('□');
    expect(p).not.toContain('语文');
  });

  it('math lists thinking and asks for an equation, without the thinking-only rules for plain questions', () => {
    const p = buildSimilarPrompt(base);
    expect(p).toMatch(/questionType 取值：.*thinking/);
    expect(p).toContain('equation');
    expect(p).not.toContain('同一种数学模型');
  });

  it.each([
    ['question type', { wrongRecord: { ...base.wrongRecord, questionType: 'thinking' } }],
    ['knowledge point id', { knowledgePoint: { ...base.knowledgePoint, id: 'math.g3.thinking.interval' } }],
  ])('thinking questions keep the same model and difficulty (%s)', (_name, patch) => {
    const p = buildSimilarPrompt({ ...base, grade: 3, ...patch });
    expect(p).toContain('同一种数学模型');
    expect(p).toContain('难度不要升级');
  });

  it('chinese uses its own rules', () => {
    const p = buildSimilarPrompt({
      ...base,
      subject: 'chinese',
      term: 'second',
      wrongRecord: { questionType: 'word-formation', prompt: '春', givenAnswer: '', expectedAnswer: '春天' },
    });
    expect(p).toContain('语文老师');
    expect(p).toContain('下册');
    expect(p).toContain('word-formation');
    expect(p).not.toContain('□');
  });
});
