import type { Term } from './student.js';

/** One character row pending import (preview or confirm). */
export interface ImportCharEntry {
  char: string;
  pinyin: string;
  words: string[];
  unit?: number;
  strokes?: number;
  radical?: string;
}

/** Dry-run result from markdown or image extract — not yet in DB. */
export interface ImportPreview {
  grade: number;
  term: Term;
  unit: number;
  entries: ImportCharEntry[];
  summary: {
    newChars: number;
    updatedChars: number;
    newWords: number;
    skippedWords: number;
  };
}

export interface ImportConfirmInput {
  grade: number;
  term: Term;
  unit: number;
  entries: ImportCharEntry[];
}

export interface ImportConfirmResult {
  charsInserted: number;
  charsUpdated: number;
  wordsInserted: number;
  wordsSkipped: number;
}
