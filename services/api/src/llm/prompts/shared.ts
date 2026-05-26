import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(__dirname, '../../seed');

interface SeedChar {
  char: string;
  pinyin: string;
  words: string[];
}

interface SeedFile {
  grade: number;
  term: 'first' | 'second';
  units: Array<{ unit: number; title: string; chars: SeedChar[] }>;
}

function loadSeedFile(name: string): SeedFile {
  return JSON.parse(readFileSync(resolve(SEED_DIR, name), 'utf8')) as SeedFile;
}

/** Few-shot examples aligned with seed JSON output shape. */
export function sampleSeedChars(
  grade: number,
  term: 'first' | 'second',
  limit = 6,
): Array<{ char: string; pinyin: string; words: string[] }> {
  const files = readdirSync(SEED_DIR).filter((f) => f.endsWith('.json'));
  const out: Array<{ char: string; pinyin: string; words: string[] }> = [];

  for (const file of files) {
    const seed = loadSeedFile(file);
    if (seed.grade !== grade || seed.term !== term) continue;
    for (const u of seed.units) {
      for (const c of u.chars) {
        out.push({ char: c.char, pinyin: c.pinyin, words: c.words.slice(0, 3) });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

export function formatFewShotJson(
  samples: Array<{ char: string; pinyin: string; words: string[] }>,
): string {
  return JSON.stringify({ entries: samples }, null, 2);
}
