import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapToKnowledgePoint, type MappingInput } from './knowledge-point-mapping.js';

const base = { grade: 1, term: 'first' } as const;

const cases: Array<[string, MappingInput, string]> = [
  ['practice pinyin-to-char', { ...base, subject: 'chinese', questionType: 'pinyin-to-char' }, 'chinese.g1.pinyin'],
  ['practice word-formation', { ...base, subject: 'chinese', questionType: 'word-formation' }, 'chinese.g1.words'],
  ['practice fill-blank', { ...base, subject: 'chinese', questionType: 'fill-blank' }, 'chinese.g1.sentence'],
  ['practice homophone g2', { subject: 'chinese', questionType: 'homophone', grade: 2, term: 'second' }, 'chinese.g2.homophone'],
  ['homework dictation', { ...base, subject: 'chinese', questionType: 'dictation' }, 'chinese.g1.literacy'],
  ['homework reading', { ...base, subject: 'chinese', questionType: 'reading' }, 'chinese.g1.reading'],
  ['chinese other → root', { ...base, subject: 'chinese', questionType: 'other' }, 'chinese'],
  ['chinese grade 3 → root', { subject: 'chinese', questionType: 'reading', grade: 3, term: 'first' }, 'chinese'],
  ['math g1 first oral-calc', { ...base, subject: 'math', questionType: 'oral-calc', prompt: '8+5=□' }, 'math.g1.add20'],
  ['math g1 second small numbers', { subject: 'math', questionType: 'oral-calc', grade: 1, term: 'second', prompt: '15-7=□' }, 'math.g1.add20'],
  ['math g1 second big numbers', { subject: 'math', questionType: 'oral-calc', grade: 1, term: 'second', prompt: '35+20=□' }, 'math.g1.add100'],
  ['math g2 add', { subject: 'math', questionType: 'oral-calc', grade: 2, term: 'first', prompt: '35+28=□' }, 'math.g2.add100'],
  ['math g2 multiply', { subject: 'math', questionType: 'oral-calc', grade: 2, term: 'first', prompt: '3×4=□' }, 'math.g2.multiply'],
  ['math g2 divide', { subject: 'math', questionType: 'oral-calc', grade: 2, term: 'second', prompt: '12÷3=□' }, 'math.g2.division'],
  ['math compare', { ...base, subject: 'math', questionType: 'compare', prompt: '8○5' }, 'math.g1.numbers'],
  ['math picture-equation', { ...base, subject: 'math', questionType: 'picture-equation' }, 'math.g1.solve'],
  ['math word-problem g2', { subject: 'math', questionType: 'word-problem', grade: 2, term: 'first' }, 'math.g2.solve'],
  ['math g2 remainder (……)', { subject: 'math', questionType: 'oral-calc', grade: 2, term: 'second', prompt: '17÷5=□……□' }, 'math.g2.remainder'],
  ['math g2 remainder (余)', { subject: 'math', questionType: 'oral-calc', grade: 2, term: 'second', prompt: '17÷5=3余□' }, 'math.g2.remainder'],
  ['math g3 remainder → div1', { subject: 'math', questionType: 'oral-calc', grade: 3, term: 'second', prompt: '47÷5=□……□' }, 'math.g3.div1'],
  ['math g3 divide', { subject: 'math', questionType: 'oral-calc', grade: 3, term: 'second', prompt: '84÷4=□' }, 'math.g3.div1'],
  ['math g3 multiply by one digit', { subject: 'math', questionType: 'oral-calc', grade: 3, term: 'first', prompt: '123×4=□' }, 'math.g3.mul1'],
  ['math g3 multiply two two-digit numbers', { subject: 'math', questionType: 'oral-calc', grade: 3, term: 'second', prompt: '23×14=□' }, 'math.g3.mul2'],
  ['math g3 multiply, two-digit result does not count', { subject: 'math', questionType: 'oral-calc', grade: 3, term: 'first', prompt: '3×4=12' }, 'math.g3.mul1'],
  ['math g3 add big numbers', { subject: 'math', questionType: 'oral-calc', grade: 3, term: 'first', prompt: '356+278=□' }, 'math.g3.add10k'],
  ['math g3 word-problem', { subject: 'math', questionType: 'word-problem', grade: 3, term: 'first' }, 'math.g3.solve'],
  ['math g3 compare → root', { subject: 'math', questionType: 'compare', grade: 3, term: 'first', prompt: '356○278' }, 'math'],
  ['math g1 thinking → solve', { ...base, subject: 'math', questionType: 'thinking' }, 'math.g1.solve'],
  ['math g2 thinking', { subject: 'math', questionType: 'thinking', grade: 2, term: 'first' }, 'math.g2.thinking'],
  ['math g3 thinking', { subject: 'math', questionType: 'thinking', grade: 3, term: 'second' }, 'math.g3.thinking'],
  ['math grade 4 → root', { subject: 'math', questionType: 'oral-calc', grade: 4, term: 'first', prompt: '8+5=□' }, 'math'],
  ['math other → root', { ...base, subject: 'math', questionType: 'other' }, 'math'],
];

describe('mapToKnowledgePoint', () => {
  it.each(cases)('%s', (_name, input, expected) => {
    expect(mapToKnowledgePoint(input)).toBe(expected);
  });

  it('only returns ids that exist in the seed file', () => {
    const ids = new Set(
      (JSON.parse(readFileSync(resolve(__dirname, '../seed/knowledge-points.json'), 'utf8')) as Array<{ id: string }>).map(
        (p) => p.id,
      ),
    );
    for (const [, input, expected] of cases) {
      expect(ids.has(expected), expected).toBe(true);
      expect(ids.has(mapToKnowledgePoint(input))).toBe(true);
    }
  });
});
