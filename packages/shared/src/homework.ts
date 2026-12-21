import type { Subject } from './wrong-record.js';
import type { Term } from './student.js';

export type HomeworkReviewStatus = 'draft' | 'confirmed' | 'cancelled';

export type HomeworkQuestionType =
  | 'word-formation'
  | 'fill-blank'
  | 'sentence'
  | 'dictation'
  | 'pinyin-to-char'
  | 'reading'
  | 'thinking'
  | 'other';

export interface Bbox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HomeworkReviewItem {
  id: string;
  reviewId: string;
  sortIndex: number;
  questionType: HomeworkQuestionType | string;
  prompt: string;
  studentAnswer: string;
  expectedAnswer: string;
  isCorrect: boolean;
  charId: string | null;
  bbox: Bbox | null;
}

export interface HomeworkReview {
  id: string;
  studentId: string;
  subject: Subject;
  grade: number;
  term: Term;
  status: HomeworkReviewStatus;
  imageSha256: string;
  createdAt: string;
  confirmedAt: string | null;
  items: HomeworkReviewItem[];
}

export interface HomeworkReviewItemPatch {
  id: string;
  questionType?: string;
  prompt?: string;
  studentAnswer?: string;
  expectedAnswer?: string;
  isCorrect?: boolean;
  charId?: string | null;
}
