import type { Subject } from '@syq/shared';

export interface MappingInput {
  subject: Subject;
  /** Practice ExerciseType or homework/question-bank question type. */
  questionType: string;
  grade: number;
  term: 'first' | 'second';
  prompt?: string;
}

const CHINESE_LEAF: Record<string, string> = {
  'pinyin-to-char': 'pinyin',
  'word-formation': 'words',
  homophone: 'homophone',
  'fill-blank': 'sentence',
  sentence: 'sentence',
  dictation: 'literacy',
  reading: 'reading',
};

function largestNumber(prompt: string): number {
  const nums = prompt.match(/\d+/g)?.map(Number) ?? [];
  return nums.length === 0 ? 0 : Math.max(...nums);
}

function mathLeaf(i: MappingInput): string | null {
  const prompt = i.prompt ?? '';
  switch (i.questionType) {
    case 'compare':
    case 'fill-blank':
      return 'numbers';
    case 'picture-equation':
    case 'word-problem':
      return 'solve';
    case 'oral-calc':
      if (i.grade === 1) {
        // 20以内 is the whole of 上册; 下册 introduces 100以内.
        return i.term === 'first' || largestNumber(prompt) <= 20 ? 'add20' : 'add100';
      }
      if (/[×x*]/.test(prompt)) return 'multiply';
      if (/[÷/]/.test(prompt)) return 'division';
      return 'add100';
    default:
      return null;
  }
}

/** Resolve to a knowledge point id; anything unrecognised lands on the subject root. */
export function mapToKnowledgePoint(input: MappingInput): string {
  const root = input.subject;
  if (input.grade !== 1 && input.grade !== 2) return root;
  const leaf =
    input.subject === 'chinese' ? (CHINESE_LEAF[input.questionType] ?? null) : mathLeaf(input);
  return leaf ? `${root}.g${input.grade}.${leaf}` : root;
}
