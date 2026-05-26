/**
 * Normalize pinyin to tone-mark form (e.g. tiān), matching seed JSON.
 * Accepts: tone marks, numeric tones (ni3), or plain (ni).
 */

const TONE_MARKS: Record<string, [string, string, string, string]> = {
  a: ['ā', 'á', 'ǎ', 'à'],
  e: ['ē', 'é', 'ě', 'è'],
  i: ['ī', 'í', 'ǐ', 'ì'],
  o: ['ō', 'ó', 'ǒ', 'ò'],
  u: ['ū', 'ú', 'ǔ', 'ù'],
  ü: ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
  v: ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
};

const MARK_TO_BASE: Record<string, string> = {};
for (const [base, marks] of Object.entries(TONE_MARKS)) {
  for (const m of marks) MARK_TO_BASE[m] = base;
  MARK_TO_BASE[base] = base;
}

/** Strip tone marks → base letters (ü→v). */
export function stripTones(pinyin: string): string {
  return [...pinyin.toLowerCase()]
    .map((c) => MARK_TO_BASE[c] ?? c)
    .join('')
    .replace(/ü/g, 'v');
}

/** Vowel that receives the tone mark (Mandarin orthography rules). */
function toneVowelChar(lower: string): string {
  if (lower.includes('a')) return 'a';
  if (lower.includes('e')) return 'e';
  if (lower.includes('ou')) return 'o';
  if (/ü|v/.test(lower)) return 'ü';
  if (lower.includes('i') && lower.includes('u')) {
    return lower.indexOf('i') < lower.indexOf('u') ? 'i' : 'u';
  }
  if (lower.includes('i')) return 'i';
  if (lower.includes('u')) return 'u';
  if (lower.includes('o')) return 'o';
  return lower[0] ?? 'a';
}

/** Apply numeric tone 1-4 (5 = neutral, no mark) to syllable. */
function applyNumericTone(syllable: string, tone: number): string {
  if (tone < 1 || tone > 4) return syllable;
  const lower = syllable.toLowerCase();
  const base = toneVowelChar(lower);
  const marks = TONE_MARKS[base === 'ü' ? 'ü' : base];
  if (!marks) return syllable;
  const idx = tone - 1;
  const pattern = base === 'ü' ? /ü|v/i : new RegExp(base, 'i');
  return syllable.replace(pattern, (m) => {
    const isUpper = m === m.toUpperCase() && m !== m.toLowerCase();
    const mark = marks[idx]!;
    return isUpper ? mark.toUpperCase() : mark;
  });
}

/** Normalize one syllable: numeric tone → marks; already marked → lowercase base+mark. */
export function normalizeSyllable(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed) return '';

  const numMatch = /^(.+?)([1-5])$/u.exec(trimmed);
  if (numMatch) {
    return applyNumericTone(numMatch[1]!, Number(numMatch[2]));
  }

  // Already has tone marks — normalize letter case, keep marks
  let out = '';
  for (const c of trimmed) {
    const lower = c.toLowerCase();
    if (MARK_TO_BASE[c] ?? MARK_TO_BASE[lower]) {
      out += c;
    } else {
      out += lower;
    }
  }
  return out;
}

/** Normalize full pinyin string (space-separated syllables). */
export function normalizePinyin(pinyin: string): string {
  return pinyin
    .trim()
    .split(/[\s]+/)
    .filter(Boolean)
    .map(normalizeSyllable)
    .join(' ');
}

/** Compare two pinyin strings after normalization. */
export function pinyinEqual(a: string, b: string): boolean {
  return normalizePinyin(a) === normalizePinyin(b);
}
