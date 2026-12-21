import { describe, expect, it } from 'vitest';
import { buildExtractQuestionsPrompt } from './extract-questions.js';

describe('buildExtractQuestionsPrompt', () => {
  it('defaults to the chinese prompt', () => {
    const p = buildExtractQuestionsPrompt({ grade: 1, term: 'first' });
    expect(p).toContain('语文老师');
    expect(p).toContain('relatedChar');
    expect(p).toBe(buildExtractQuestionsPrompt({ grade: 1, term: 'first', subject: 'chinese' }));
  });

  it('math variant asks for parseable expressions', () => {
    const p = buildExtractQuestionsPrompt({ grade: 2, term: 'second', subject: 'math' });
    expect(p).toContain('数学老师');
    expect(p).toContain('2 年级');
    expect(p).toContain('下册');
    expect(p).toContain('8+5=□');
    expect(p).toContain('口算');
    expect(p).not.toContain('语文');
  });

  it('math variant knows 思维拓展 and asks for an equation', () => {
    const p = buildExtractQuestionsPrompt({ grade: 3, term: 'first', subject: 'math' });
    expect(p).toMatch(/questionType 取值：.*thinking/);
    expect(p).toContain('equation');
    expect(p).toContain('3……2');
    expect(buildExtractQuestionsPrompt({ grade: 3, term: 'first' })).not.toContain('thinking');
  });
});
