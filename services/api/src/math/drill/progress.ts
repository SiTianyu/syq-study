import { DRILL_ROUND_SIZE } from '@syq/shared';
import type { DrillLevel } from './levels.js';

const PASS_SCORE = 18;
const SPEED_WINDOW = 30;
const SPEED_MIN_CORRECT = 29;
const SLOW_FACTOR = 1.5;
const RECENT_PER_FACT = 3;

/** A submitted round, oldest first. `independent` = right without a hint. */
export interface PlayedRound {
  levelId: string;
  countsForUnlock: boolean;
  independent: number;
}

export function starsFor(independent: number): 1 | 2 | 3 {
  if (independent >= DRILL_ROUND_SIZE) return 3;
  return independent >= DRILL_ROUND_SIZE - 1 ? 2 : 1;
}

function countingScores(levelId: string, rounds: readonly PlayedRound[]): number[] {
  return rounds.filter((r) => r.levelId === levelId && r.countsForUnlock).map((r) => r.independent);
}

/**
 * Passed by one perfect counting round, or by any two consecutive counting rounds of the level
 * reaching the score; never un-passes.
 */
export function isPassed(levelId: string, rounds: readonly PlayedRound[]): boolean {
  const scores = countingScores(levelId, rounds);
  return scores.some(
    (score, i) => score >= DRILL_ROUND_SIZE || (i > 0 && score + scores[i - 1]! >= PASS_SCORE),
  );
}

/** How many of the next counting round would pass a level that is not yet passed. */
export function correctNeededToPass(levelId: string, rounds: readonly PlayedRound[]): number {
  const latest = countingScores(levelId, rounds).at(-1) ?? 0;
  return Math.min(DRILL_ROUND_SIZE, PASS_SCORE - latest);
}

/** Levels open in order: the first, then each one whose predecessor is open and passed. */
export function unlockedLevelIds(levels: readonly DrillLevel[], rounds: readonly PlayedRound[]): Set<string> {
  const open = new Set<string>();
  for (const level of levels) {
    open.add(level.id);
    if (!isPassed(level.id, rounds)) break;
  }
  return open;
}

/** The first open level still to be passed. */
export function recommendedLevelId(levels: readonly DrillLevel[], rounds: readonly PlayedRound[]): string {
  const open = unlockedLevelIds(levels, rounds);
  const frontier = levels.find((l) => open.has(l.id) && !isPassed(l.id, rounds));
  return (frontier ?? levels[levels.length - 1]!).id;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export interface AnswerSample {
  factKey: string;
  independent: boolean;
  durationMs: number;
}

/** Speed is only mentioned once the last 30 answers, newest first, are nearly all right. */
export function isAccuracySteady(newestFirst: readonly AnswerSample[]): boolean {
  const recent = newestFirst.slice(0, SPEED_WINDOW);
  return recent.length === SPEED_WINDOW && recent.filter((a) => a.independent).length >= SPEED_MIN_CORRECT;
}

/** Facts recently missed, then facts answered much slower than usual. */
export function weakFactKeys(newestFirst: readonly AnswerSample[]): string[] {
  const byFact = new Map<string, AnswerSample[]>();
  for (const answer of newestFirst) {
    const list = byFact.get(answer.factKey) ?? [];
    if (list.length < RECENT_PER_FACT) byFact.set(answer.factKey, [...list, answer]);
  }
  const usual = median(newestFirst.map((a) => a.durationMs));
  const shaky: string[] = [];
  const slow: string[] = [];
  for (const [factKey, answers] of byFact) {
    if (answers.some((a) => !a.independent)) shaky.push(factKey);
    else if (median(answers.map((a) => a.durationMs)) > usual * SLOW_FACTOR) slow.push(factKey);
  }
  return [...shaky, ...slow];
}
