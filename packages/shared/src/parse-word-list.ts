export interface ParsedWord {
  word: string;
  meaning: string;
}

export interface ParsedWordList {
  words: ParsedWord[];
  /** Lines that could not be split into an English part and a Chinese part. */
  invalid: string[];
}

/**
 * One entry per line: English (possibly several words, e.g. "how many") followed by the
 * Chinese meaning. The split point is the first non-ASCII character, because meanings may
 * start with full-width punctuation ("hooray （表示欢乐）好极了") and contain digits ("数到10").
 */
export function parseWordList(text: string): ParsedWordList {
  const words: ParsedWord[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const cut = line.search(/[^\x00-\x7f]/);
    const word = cut > 0 ? line.slice(0, cut).trim().replace(/\s+/g, ' ') : '';
    const meaning = cut > 0 ? line.slice(cut).trim() : '';
    if (word === '' || meaning === '') invalid.push(line);
    else words.push({ word, meaning });
  }
  return { words, invalid };
}
