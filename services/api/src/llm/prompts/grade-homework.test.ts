import { describe, expect, it } from 'vitest';
import { buildGradeHomeworkPrompt } from './grade-homework.js';

describe('buildGradeHomeworkPrompt', () => {
  it('includes grade and term', () => {
    const p = buildGradeHomeworkPrompt({ grade: 1, term: 'second' });
    expect(p).toContain('1 年级');
    expect(p).toContain('下册');
    expect(p).toContain('questionType');
    expect(p).toContain('bbox');
  });

  it('chinese stays the default', () => {
    const p = buildGradeHomeworkPrompt({ grade: 1, term: 'first' });
    expect(p).toContain('语文老师');
    expect(p).toBe(buildGradeHomeworkPrompt({ grade: 1, term: 'first', subject: 'chinese' }));
  });

  it('math variant asks for parseable expressions', () => {
    const p = buildGradeHomeworkPrompt({ grade: 1, term: 'first', subject: 'math' });
    expect(p).toContain('数学老师');
    expect(p).toContain('8+5=□');
    expect(p).toContain('口算');
    expect(p).toContain('isCorrect');
    expect(p).not.toContain('语文');
  });

  it('math variant knows 思维拓展 and asks for an equation', () => {
    const p = buildGradeHomeworkPrompt({ grade: 3, term: 'second', subject: 'math' });
    expect(p).toMatch(/questionType 取值：.*thinking/);
    expect(p).toContain('equation');
  });
});
