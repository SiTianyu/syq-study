import type { EnglishMatchResult, EnglishWord } from '@syq/shared';

export interface MatchTile {
  id: string;
  wordId: string;
  lang: 'en' | 'cn';
  text: string;
}

export function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function buildTiles(words: readonly EnglishWord[]): MatchTile[] {
  return shuffle(
    words.flatMap((w): MatchTile[] => [
      { id: `${w.id}:en`, wordId: w.id, lang: 'en', text: w.word },
      { id: `${w.id}:cn`, wordId: w.id, lang: 'cn', text: w.meaning },
    ]),
  );
}

export function resultMessage(completed: number): string {
  if (completed >= 20) return '完美！太棒了！';
  if (completed >= 10) return '很不错哦！';
  return '再接再厉！';
}

/**
 * Takes the next screen's words from the front of `deck`. When the deck runs dry the pool is
 * reshuffled, skipping words already on this screen so a screen never shows a word twice.
 */
export function dealScreen(
  pool: readonly EnglishWord[],
  deck: readonly EnglishWord[],
  size: number,
): { screen: EnglishWord[]; deck: EnglishWord[] } {
  const screen: EnglishWord[] = [];
  let rest = [...deck];
  const want = Math.min(size, pool.length);
  while (screen.length < want) {
    if (rest.length === 0) {
      rest = shuffle(pool.filter((w) => !screen.some((s) => s.id === w.id)));
    }
    screen.push(rest.shift()!);
  }
  return { screen, deck: rest };
}

/**
 * One entry per word per round. A word missed this round is reported as a miss only,
 * even if it was matched later, so it cannot be missed and resolved in the same round.
 * Words never touched are omitted.
 */
export function summarizeResults(
  missed: ReadonlyMap<string, string>,
  matched: ReadonlySet<string>,
): EnglishMatchResult[] {
  const results: EnglishMatchResult[] = [];
  for (const [wordId, givenMeaning] of missed) {
    results.push({ wordId, correct: false, givenMeaning });
  }
  for (const wordId of matched) {
    if (!missed.has(wordId)) results.push({ wordId, correct: true });
  }
  return results;
}
