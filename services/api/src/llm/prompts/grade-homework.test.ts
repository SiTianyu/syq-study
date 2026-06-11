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
});
