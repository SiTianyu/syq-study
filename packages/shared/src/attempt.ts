import type { ExerciseType } from './exercise.js';

export interface Attempt {
  id: string;
  studentId: string;
  exerciseId: string;
  exerciseType: ExerciseType;
  charId: string;
  correct: boolean;
  givenAnswer: string;
  expectedAnswer: string;
  durationMs: number;
  attemptedAt: string;
}

export type AttemptInput = Omit<Attempt, 'id' | 'attemptedAt'> & {
  hintCount?: number;
  difficulty?: 1 | 2 | 3;
};
