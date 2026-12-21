import type { Bbox } from './homework.js';

/**
 * One question extracted from a photographed (printed) question — pre-fill for the
 * question-bank capture preview. Unlike homework grading there is no student answer
 * and no correctness; just the prompt + reference answer for later 举一反三 (phase 4).
 */
export interface ExtractedQuestion {
  questionType: string;
  prompt: string;
  expectedAnswer: string;
  /** Single related 汉字, if the model can pick one. Used to link a char_id. */
  relatedChar?: string;
  /** Optional location in the source image (0–1 relative). Enables overlay. */
  bbox?: Bbox;
}

/** Dry-run result from `POST /api/questions/extract` — not yet persisted. */
export interface ExtractQuestionsResult {
  questions: ExtractedQuestion[];
}

/**
 * Text half of `POST /api/questions` (the image rides along as multipart, not JSON).
 * Each question becomes one `wrong_records` row with source='manual'.
 */
export interface CreateQuestionsInput {
  studentId: string;
  questions: ExtractedQuestion[];
}
