import type { Term } from './student.js';

export type WrongRecordSource = 'practice' | 'homework';

export type Subject = 'chinese';

export interface WrongRecord {
  id: string;
  studentId: string;
  source: WrongRecordSource;
  subject: Subject;
  questionType: string;
  title: string;
  prompt: string;
  givenAnswer: string;
  expectedAnswer: string;
  charId: string | null;
  homeworkItemId: string | null;
  attemptId: string | null;
  missCount: number;
  lastMissedAt: string;
  lastReviewedAt: string | null;
  resolvedAt: string | null;
  nextReviewAt: string;
}
