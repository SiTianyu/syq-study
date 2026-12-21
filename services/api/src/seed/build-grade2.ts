// One-off generator: sources/grade2-*.md (生字 + 组词, no pinyin) → grade2-*.json
// seed files, with pinyin filled in by the configured LLM provider.
//
// Run:
//   pnpm --filter @syq/api seed:build-grade2            # calls the LLM
//   pnpm --filter @syq/api seed:build-grade2 --dry-run  # no LLM, pinyin left ""
//   pnpm --filter @syq/api seed:build-grade2 --term=first
//
// Deliberately NOT wired into db/seed.ts: the JSON it writes is committed, so a
// normal `pnpm seed` never needs an API key. Re-run this only when the source
// 生字表 changes.
//
// Why the LLM at all: the sources have no pinyin and the repo has no char→pinyin
// dictionary (import/pinyin.ts only *normalizes* an existing reading). The known
// weakness is 多音字 — a dictionary lookup can't pick the right reading either,
// so we send each char's 组词 as context and write every 多音字 to a review file
// for a human to check. See grade2-pinyin-review.md after a run.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeSyllable, stripTones } from '../import/pinyin.js';
import { getProvider } from '../llm/index.js';
import type { PinyinAnnotation } from '../llm/types.js';
import {
  flattenChars,
  parseTextbookMarkdown,
  type TextbookChar,
  type TextbookUnit,
} from './textbook-markdown.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GRADE = 2;
/** Chars per LLM request. Large enough to keep the run cheap, small enough that
 *  one bad response doesn't cost the whole term. */
const BATCH_SIZE = 50;
const RETRY_BATCH_SIZE = 10;

type Term = 'first' | 'second';

interface SeedChar {
  char: string;
  pinyin: string;
  words: string[];
}

interface SeedFile {
  grade: number;
  term: Term;
  units: Array<{ unit: number; title: string; chars: SeedChar[] }>;
}

const TERMS: Array<{ term: Term; source: string; out: string; label: string }> = [
  { term: 'first', source: 'grade2-first.md', out: 'grade2-first.json', label: '上册' },
  { term: 'second', source: 'grade2-second.md', out: 'grade2-second.json', label: '下册' },
];

const TONE_MARK_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/gu;

/**
 * Human corrections to the model's 多音字 choices, keyed `term:char`.
 *
 * Principle these follow: a 生字表 annotates the reading used **in that 课**, so
 * when a char's 组词 span several readings the lesson wins. The model applied
 * this correctly for most chars (发 → fà from 头发 in 妈妈睡了) but not these.
 *
 * Kept here rather than edited into the JSON so re-running the generator does
 * not silently undo the fix.
 */
const PINYIN_OVERRIDES: Record<string, { pinyin: string; why: string }> = {
  'first:担': { pinyin: 'dàn', why: '课文《朱德的扁担》取「扁担」biǎndan，非「担当」dān' },
  'first:切': { pinyin: 'qiè', why: '课文《雾在哪里》取「一切」qiè，非「切开」qiē' },
};

type Validation = { ok: true; pinyin: string } | { ok: false; reason: string };

/**
 * Structural check only — catches malformed output (digits, spaces, multiple tone
 * marks, non-latin junk), NOT a wrong-but-plausible reading. Runs the value
 * through normalizeSyllable first so `tian1` is repaired rather than rejected.
 */
function validatePinyin(raw: string): Validation {
  const pinyin = normalizeSyllable(raw);
  if (!pinyin) return { ok: false, reason: '空值' };
  if (/\s/u.test(pinyin)) return { ok: false, reason: '含空格' };
  if (/\d/u.test(pinyin)) return { ok: false, reason: '数字声调未能转换' };

  const marks = pinyin.match(TONE_MARK_RE)?.length ?? 0;
  if (marks > 1) return { ok: false, reason: `${marks} 个声调符号（应为 0 或 1）` };

  const base = stripTones(pinyin);
  if (!/^[a-z]+$/u.test(base)) return { ok: false, reason: `含非拼音字符：${base}` };
  if (base.length > 6) return { ok: false, reason: `音节过长：${base}` };

  return { ok: true, pinyin };
}

function batch<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Ask the provider for pinyin, keyed by char. Never throws — a failed batch just
 *  contributes nothing, and the caller retries the gap. */
async function annotate(
  chars: TextbookChar[],
  term: Term,
): Promise<Map<string, PinyinAnnotation>> {
  const found = new Map<string, PinyinAnnotation>();
  const provider = getProvider();

  const result = await provider.annotatePinyin({
    chars: chars.map((c) => ({ char: c.char, words: c.words })),
    grade: GRADE,
    term,
  });

  for (const entry of result.entries) {
    // Guard against the model echoing a char we didn't ask about.
    if (!chars.some((c) => c.char === entry.char)) continue;
    if (!found.has(entry.char)) found.set(entry.char, entry);
  }
  return found;
}

async function collectAnnotations(
  chars: TextbookChar[],
  term: Term,
  label: string,
): Promise<{ annotations: Map<string, PinyinAnnotation>; failures: string[] }> {
  const annotations = new Map<string, PinyinAnnotation>();
  const failures: string[] = [];

  const batches = batch(chars, BATCH_SIZE);
  for (const [i, group] of batches.entries()) {
    process.stdout.write(`  ${label} 批次 ${i + 1}/${batches.length} (${group.length} 字) … `);
    try {
      const got = await annotate(group, term);
      for (const [char, entry] of got) annotations.set(char, entry);
      console.log(`${got.size}/${group.length}`);
    } catch (err) {
      console.log(`失败: ${err instanceof Error ? err.message : String(err)}`);
      failures.push(`批次 ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Second pass over whatever is still missing, in small batches — a single
  // dropped char shouldn't require re-running the whole term.
  const missing = chars.filter((c) => !annotations.has(c.char));
  if (missing.length > 0) {
    console.log(`  ${label} 补漏 ${missing.length} 字 …`);
    for (const group of batch(missing, RETRY_BATCH_SIZE)) {
      try {
        const got = await annotate(group, term);
        for (const [char, entry] of got) annotations.set(char, entry);
      } catch (err) {
        failures.push(`补漏: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  return { annotations, failures };
}

interface Issue {
  char: string;
  unit: number;
  lesson: string;
  detail: string;
}

interface TermResult {
  term: Term;
  label: string;
  seed: SeedFile;
  chars: TextbookChar[];
  polyphonic: Array<{ entry: PinyinAnnotation; char: TextbookChar }>;
  repaired: Issue[];
  overridden: Issue[];
  invalid: Issue[];
  missing: Issue[];
  failures: string[];
}

function unitTitle(unit: TextbookUnit): string {
  // chars.unit (INTEGER) is all the DB keeps; SeedFile.title is never inserted.
  // Put the 课 list here so the only human-readable provenance isn't lost.
  return `第${unit.unit}单元：${unit.lessons.join('、')}`;
}

async function buildTerm(
  spec: (typeof TERMS)[number],
  dryRun: boolean,
): Promise<TermResult> {
  const source = readFileSync(resolve(__dirname, 'sources', spec.source), 'utf8');
  const units = parseTextbookMarkdown(source);
  const chars = flattenChars(units);
  console.log(
    `${spec.label}: ${units.length} 单元 / ${units.reduce((n, u) => n + u.lessons.length, 0)} 课 / ${chars.length} 字`,
  );

  const { annotations, failures } = dryRun
    ? { annotations: new Map<string, PinyinAnnotation>(), failures: [] }
    : await collectAnnotations(chars, spec.term, spec.label);

  const polyphonic: TermResult['polyphonic'] = [];
  const repaired: Issue[] = [];
  const overridden: Issue[] = [];
  const invalid: Issue[] = [];
  const missing: Issue[] = [];

  const seed: SeedFile = {
    grade: GRADE,
    term: spec.term,
    units: units.map((u) => ({
      unit: u.unit,
      title: unitTitle(u),
      chars: u.chars.map((c) => {
        const entry = annotations.get(c.char);
        if (!entry) {
          if (!dryRun) missing.push({ char: c.char, unit: c.unit, lesson: c.lesson, detail: '未返回拼音' });
          return { char: c.char, pinyin: '', words: c.words };
        }

        const check = validatePinyin(entry.pinyin);
        if (!check.ok) {
          invalid.push({
            char: c.char,
            unit: c.unit,
            lesson: c.lesson,
            detail: `"${entry.pinyin}" — ${check.reason}`,
          });
          return { char: c.char, pinyin: '', words: c.words };
        }
        if (check.pinyin !== entry.pinyin) {
          repaired.push({
            char: c.char,
            unit: c.unit,
            lesson: c.lesson,
            detail: `"${entry.pinyin}" → "${check.pinyin}"`,
          });
        }

        const override = PINYIN_OVERRIDES[`${spec.term}:${c.char}`];
        if (override && override.pinyin !== check.pinyin) {
          overridden.push({
            char: c.char,
            unit: c.unit,
            lesson: c.lesson,
            detail: `"${check.pinyin}" → "${override.pinyin}"：${override.why}`,
          });
        }
        const pinyin = override?.pinyin ?? check.pinyin;

        if (entry.polyphonic === true || (entry.alternatives?.length ?? 0) > 0) {
          polyphonic.push({ entry: { ...entry, pinyin }, char: c });
        }
        return { char: c.char, pinyin, words: c.words };
      }),
    })),
  };

  return {
    term: spec.term,
    label: spec.label,
    seed,
    chars,
    polyphonic,
    repaired,
    overridden,
    invalid,
    missing,
    failures,
  };
}

/** Same char taught in both terms should get the same reading unless it's a 多音字. */
function crossTermConflicts(results: TermResult[]): string[] {
  if (results.length < 2) return [];
  const byChar = new Map<string, Map<Term, string>>();
  for (const r of results) {
    for (const u of r.seed.units) {
      for (const c of u.chars) {
        if (!c.pinyin) continue;
        const seen = byChar.get(c.char) ?? new Map<Term, string>();
        seen.set(r.term, c.pinyin);
        byChar.set(c.char, seen);
      }
    }
  }

  const conflicts: string[] = [];
  for (const [char, seen] of byChar) {
    if (seen.size < 2) continue;
    const readings = [...new Set(seen.values())];
    if (readings.length > 1) {
      conflicts.push(`${char}: 上册 ${seen.get('first')} / 下册 ${seen.get('second')}`);
    }
  }
  return conflicts;
}

function issueTable(title: string, issues: Issue[]): string {
  if (issues.length === 0) return '';
  const rows = issues
    .map((i) => `| ${i.char} | 第${i.unit}单元 | ${i.lesson} | ${i.detail} |`)
    .join('\n');
  return `\n## ${title}（${issues.length}）\n\n| 生字 | 单元 | 课 | 说明 |\n|---|---|---|---|\n${rows}\n`;
}

function buildReview(results: TermResult[], conflicts: string[]): string {
  const parts: string[] = [
    '# 二年级生字表拼音复核',
    '',
    '由 `src/seed/build-grade2.ts` 生成。拼音来自 LLM，**未经字典校验**。',
    '下面是需要人工确认的部分 —— 结构性错误已被拦截（写成空拼音），',
    '但「读音合法但选错」只能靠人眼，重点看多音字一节。',
    '',
  ];

  for (const r of results) {
    parts.push(`## ${r.label}`);
    parts.push('');
    const total = r.chars.length;
    const filled = r.seed.units.flatMap((u) => u.chars).filter((c) => c.pinyin).length;
    parts.push(`- 生字 ${total}，已标注 ${filled}，缺失 ${total - filled}`);
    parts.push(`- 多音字 ${r.polyphonic.length}`);
    if (r.failures.length > 0) parts.push(`- 请求失败：${r.failures.join('；')}`);
    parts.push('');

    if (r.polyphonic.length > 0) {
      parts.push('### 多音字（请核对读音是否符合组词）');
      parts.push('');
      parts.push('| 生字 | 采用读音 | 其他读音 | 组词 | 单元 / 课 |');
      parts.push('|---|---|---|---|---|');
      for (const { entry, char } of r.polyphonic) {
        const alts = entry.alternatives?.join('、') ?? '—';
        parts.push(
          `| ${char.char} | ${entry.pinyin} | ${alts} | ${char.words.join('、')} | 第${char.unit}单元 ${char.lesson} |`,
        );
      }
      parts.push('');
    }

    parts.push(issueTable(`${r.label} 人工覆盖（PINYIN_OVERRIDES）`, r.overridden));
    parts.push(issueTable(`${r.label} 拼音格式已自动修正`, r.repaired));
    parts.push(issueTable(`${r.label} 拼音非法（已留空，需补）`, r.invalid));
    parts.push(issueTable(`${r.label} 未返回拼音（需补）`, r.missing));
  }

  if (conflicts.length > 0) {
    parts.push(`## 上下册读音不一致（${conflicts.length}）`);
    parts.push('');
    parts.push('同一个字在两册被标了不同读音。若不是多音字，至少有一边错了。');
    parts.push('');
    for (const c of conflicts) parts.push(`- ${c}`);
    parts.push('');
  }

  return parts.filter((p) => p !== '').join('\n') + '\n';
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const termArg = args.find((a) => a.startsWith('--term='))?.split('=')[1];
  const specs = termArg ? TERMS.filter((t) => t.term === termArg) : TERMS;

  if (specs.length === 0) {
    console.error(`unknown --term=${termArg} (expected first or second)`);
    process.exit(2);
  }
  if (dryRun) console.log('DRY RUN — 不调用 LLM，拼音留空\n');

  const results: TermResult[] = [];
  for (const spec of specs) {
    results.push(await buildTerm(spec, dryRun));
  }

  const conflicts = crossTermConflicts(results);
  const blocking = results.reduce((n, r) => n + r.missing.length + r.invalid.length, 0);

  // Refuse to write a seed with holes in it — a char with pinyin "" would break
  // the pinyin-to-char exercise silently. Dry runs are exempt by definition.
  if (blocking > 0 && !dryRun) {
    const reviewPath = resolve(__dirname, 'grade2-pinyin-review.md');
    writeFileSync(reviewPath, buildReview(results, conflicts), 'utf8');
    console.error(`\n${blocking} 个生字缺少可用拼音，未写入 seed JSON。`);
    console.error(`详见 ${reviewPath}`);
    process.exit(1);
  }

  for (const r of results) {
    const spec = TERMS.find((t) => t.term === r.term)!;
    const words = new Set(r.seed.units.flatMap((u) => u.chars.flatMap((c) => c.words)));
    // A dry run has no pinyin, so writing would replace a good seed file with an
    // empty one. Parse/count only.
    if (dryRun) {
      console.log(`\n(dry-run，未写入) ${spec.out}: ${r.chars.length} 字 / ${words.size} 词（去重）`);
      continue;
    }
    const path = resolve(__dirname, spec.out);
    writeFileSync(path, `${JSON.stringify(r.seed, null, 2)}\n`, 'utf8');
    console.log(`\n写入 ${spec.out}: ${r.chars.length} 字 / ${words.size} 词（去重）`);
  }

  const reviewPath = resolve(__dirname, 'grade2-pinyin-review.md');
  writeFileSync(reviewPath, buildReview(results, conflicts), 'utf8');
  console.log(`复核清单 → ${reviewPath}`);

  const poly = results.reduce((n, r) => n + r.polyphonic.length, 0);
  console.log(`\n多音字 ${poly} 个待人工确认；上下册读音冲突 ${conflicts.length} 个。`);
}

await main();
