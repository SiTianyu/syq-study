import type { Term } from './student.js';

export type WrongRecordSource = 'practice' | 'homework' | 'manual';

export type Subject = 'chinese' | 'math';

/** English has no knowledge points or assessments, so it is not a `Subject`. */
export type WrongRecordSubject = Subject | 'english';

export interface WrongRecord {
  id: string;
  studentId: string;
  source: WrongRecordSource;
  subject: WrongRecordSubject;
  questionType: string;
  title: string;
  prompt: string;
  givenAnswer: string;
  expectedAnswer: string;
  charId: string | null;
  homeworkItemId: string | null;
  attemptId: string | null;
  /** Persisted source photo (question-bank capture, source='manual'). Null otherwise. */
  imageId: string | null;
  missCount: number;
  lastMissedAt: string;
  lastReviewedAt: string | null;
  resolvedAt: string | null;
  nextReviewAt: string;
}
