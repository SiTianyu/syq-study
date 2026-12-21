import { describe, expect, it } from 'vitest';
import { buildAnnotatePinyinPrompt } from './annotate-pinyin.js';

const CHARS = [
  { char: '两', words: ['两个', '两天', '两条'] },
  { char: '乐', words: ['快乐', '乐园'] },
];

describe('buildAnnotatePinyinPrompt', () => {
  it('includes grade and term label', () => {
    const prompt = buildAnnotatePinyinPrompt({ grade: 2, term: 'first', chars: CHARS });

    expect(prompt).toContain('2年级上册');
    expect(buildAnnotatePinyinPrompt({ grade: 2, term: 'second', chars: CHARS })).toContain(
      '2年级下册',
    );
  });

  it('lists each char with its 组词, tab separated', () => {
    const prompt = buildAnnotatePinyinPrompt({ grade: 2, term: 'first', chars: CHARS });

    expect(prompt).toContain('两\t两个、两天、两条');
    expect(prompt).toContain('乐\t快乐、乐园');
  });

  it('caps 组词 at three per char to keep the batch prompt small', () => {
    const prompt = buildAnnotatePinyinPrompt({
      grade: 2,
      term: 'first',
      chars: [{ char: '发', words: ['头发', '发现', '发明', '发生', '发火'] }],
    });

    expect(prompt).toContain('发\t头发、发现、发明');
    expect(prompt).not.toContain('发生');
  });

  it('demands tone marks and context-correct 多音字 readings', () => {
    const prompt = buildAnnotatePinyinPrompt({ grade: 2, term: 'first', chars: CHARS });

    expect(prompt).toContain('带声调符号');
    expect(prompt).toContain('多音字按所给组词的读音标注');
    expect(prompt).toContain('每一个');
  });
});
