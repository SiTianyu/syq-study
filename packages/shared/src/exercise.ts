interface ExerciseBase {
  id: string;
  grade: number;
  term: 'first' | 'second';
  unit: number;
  difficulty: 1 | 2 | 3;
  charId: string;
}

export interface PinyinToCharExercise extends ExerciseBase {
  type: 'pinyin-to-char';
  prompt: { pinyin: string };
  answer: { char: string };
  options?: string[];
}

export interface WordFormationExercise extends ExerciseBase {
  type: 'word-formation';
  prompt: { char: string };
  answer: { words: string[] };
  options: string[];
}

export interface FillBlankExercise extends ExerciseBase {
  type: 'fill-blank';
  prompt: { sentence: string; blankIndex: number };
  answer: { char: string };
  options: string[];
}

export interface HomophoneExercise extends ExerciseBase {
  type: 'homophone';
  prompt: { pinyin: string; sentence: string };
  answer: { char: string };
  options: string[];
}

export type Exercise =
  | PinyinToCharExercise
  | WordFormationExercise
  | FillBlankExercise
  | HomophoneExercise;

export type ExerciseType = Exercise['type'];

export const EXERCISE_TYPES: readonly ExerciseType[] = [
  'pinyin-to-char',
  'word-formation',
  'fill-blank',
  'homophone',
] as const;
