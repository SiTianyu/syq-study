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

const HAS_REMAINDER = /……|\.{3,}|余/;

/** Two-digit-or-longer operands left of the "=", which decide 乘一位数 vs 乘两位数. */
function multiDigitOperands(prompt: string): number {
  const left = prompt.split(/[=＝]/)[0] ?? prompt;
  return left.match(/\d{2,}/g)?.length ?? 0;
}

function mathLeaf(i: MappingInput): string | null {
  const prompt = i.prompt ?? '';
  switch (i.questionType) {
    case 'thinking':
      // 一年级 has no 思维拓展 subtree; the parent node is refined by the diagnosis.
      return i.grade === 1 ? 'solve' : 'thinking';
    case 'compare':
    case 'fill-blank':
      // 三年级 has no 数的认识 node.
      return i.grade === 3 ? null : 'numbers';
    case 'picture-equation':
    case 'word-problem':
      return 'solve';
    case 'oral-calc':
      if (i.grade === 1) {
        // 20以内 is the whole of 上册; 下册 introduces 100以内.
        return i.term === 'first' || largestNumber(prompt) <= 20 ? 'add20' : 'add100';
      }
      if (i.grade === 2) {
        if (HAS_REMAINDER.test(prompt)) return 'remainder';
        if (/[×x*]/.test(prompt)) return 'multiply';
        if (/[÷/]/.test(prompt)) return 'division';
        return 'add100';
      }
      if (HAS_REMAINDER.test(prompt) || /[÷/]/.test(prompt)) return 'div1';
      if (/[×x*]/.test(prompt)) return multiDigitOperands(prompt) >= 2 ? 'mul2' : 'mul1';
      return 'add10k';
    default:
      return null;
  }
}

/** Resolve to a knowledge point id; anything unrecognised lands on the subject root. */
export function mapToKnowledgePoint(input: MappingInput): string {
  const root = input.subject;
  // The chinese tree stops at 二年级; math now reaches 三年级.
  const maxGrade = input.subject === 'math' ? 3 : 2;
  if (input.grade < 1 || input.grade > maxGrade) return root;
  const leaf =
    input.subject === 'chinese' ? (CHINESE_LEAF[input.questionType] ?? null) : mathLeaf(input);
  return leaf ? `${root}.g${input.grade}.${leaf}` : root;
}
