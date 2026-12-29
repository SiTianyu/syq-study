import type { MathDifficulty, MathGrade } from '@syq/shared';
import { pick, type Rng } from './random.js';

export interface GeneratedQuestion {
  prompt: string;
  expectedAnswer: string;
  /** Parent-facing worked explanation. */
  solution: string;
  /** A form `verifyEquation` understands; omitted when the answer is not a plain number. */
  equation?: string;
}

export interface TopicTemplate {
  generate(rng: Rng, difficulty: MathDifficulty): GeneratedQuestion;
}

export type Scenario = (rng: Rng, difficulty: MathDifficulty, grade: MathGrade) => GeneratedQuestion;

export function fromScenarios(
  grade: MathGrade,
  byDifficulty: Record<MathDifficulty, readonly Scenario[]>,
): TopicTemplate {
  return {
    generate: (rng, difficulty) => pick(rng, byDifficulty[difficulty])(rng, difficulty, grade),
  };
}
