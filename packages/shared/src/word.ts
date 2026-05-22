import type { Term } from './student.js';

export interface Char {
  id: string;
  char: string;
  pinyin: string;
  grade: number;
  term: Term;
  unit: number;
  strokes?: number;
  radical?: string;
}

export interface Word {
  id: string;
  text: string;
  pinyin: string;
  charIds: string[];
  grade: number;
  term: Term;
  unit: number;
  meaning?: string;
}

export interface Sentence {
  id: string;
  text: string;
  pinyin?: string;
  grade: number;
  term: Term;
  unit: number;
  source?: string;
}
