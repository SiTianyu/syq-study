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
