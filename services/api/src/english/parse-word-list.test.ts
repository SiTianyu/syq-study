import { describe, expect, it } from 'vitest';
import { parseWordList } from '@syq/shared';

describe('parseWordList', () => {
  it.each([
    ['one 一', 'one', '一'],
    ['how many 多少（询问数量）', 'how many', '多少（询问数量）'],
    ['count （按顺序）数数', 'count', '（按顺序）数数'],
    ['count to ten 数到10', 'count to ten', '数到10'],
    ['  EXIT   出口  ', 'EXIT', '出口'],
    ['say  no 说不', 'say no', '说不'],
    ['they 他（她、它）们', 'they', '他（她、它）们'],
  ])('splits %j', (line, word, meaning) => {
    expect(parseWordList(line)).toEqual({ words: [{ word, meaning }], invalid: [] });
  });

  it('handles CRLF, blank lines, and reports lines without an English part or meaning', () => {
    const r = parseWordList('red 红色；红的\r\n\r\n要不要我再出一版？\r\nlonely\r\nblue 蓝色');
    expect(r.words.map((w) => w.word)).toEqual(['red', 'blue']);
    expect(r.invalid).toEqual(['要不要我再出一版？', 'lonely']);
  });
});
