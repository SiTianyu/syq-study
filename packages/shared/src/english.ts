export interface EnglishWord {
  id: string;
  word: string;
  meaning: string;
}

export interface EnglishMatchResult {
  wordId: string;
  correct: boolean;
  /** The Chinese meaning the child wrongly paired the word with (misses only). */
  givenMeaning?: string;
}

export interface EnglishImportResult {
  added: number;
  /** Words already in the library (case-insensitive) — left untouched. */
  duplicates: number;
  /** Lines that could not be parsed, echoed back so the parent can fix them. */
  invalid: string[];
}
