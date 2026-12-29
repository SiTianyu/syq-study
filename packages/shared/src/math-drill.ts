export type DrillSkill =
  | 'times-table'
  | 'table-division'
  | 'round-product'
  | 'split-multiply'
  | 'special-number';

export type DrillForm = 'result' | 'missing-factor' | 'missing-divisor' | 'missing-dividend';

export const DRILL_ROUND_SIZE = 10;

export interface DrillStep {
  equation: string;
  note?: string;
}

export interface DrillQuestion {
  id: string;
  /** Level the fact comes from; a review question keeps its original one. */
  levelId: string;
  skill: DrillSkill;
  form: DrillForm;
  /** Shared by both orders of a multiplication. */
  factKey: string;
  prompt: string;
  answer: number;
  steps: DrillStep[];
  /** Shown on request; must not give the answer away. */
  hint: string;
}

export interface DrillRoundQuestion extends DrillQuestion {
  /** Asked a few questions later if this one is missed. */
  similar: DrillQuestion;
}

export type DrillRoundMode = 'level' | 'review';

export interface DrillRound {
  id: string;
  levelId: string;
  levelName: string;
  mode: DrillRoundMode;
  questions: DrillRoundQuestion[];
}

export type DrillErrorType =
  | 'neighbor-fact'
  | 'added-instead'
  | 'split-partial'
  | 'addition-slip'
  | 'skipped'
  | 'other';

export interface DrillAnswer {
  questionId: string;
  given: number | null;
  durationMs: number;
  hintUsed: boolean;
}

export interface DrillRoundResult {
  correct: number;
  /** Right only after looking at the hint; counted in `correct` but not towards unlocking. */
  hinted: number;
  total: number;
  durationMs: number;
  stars: 1 | 2 | 3;
  wrong: DrillQuestion[];
  unlockedLevelId?: string;
  nextLevelId: string;
  /** Unprompted right answers the next round of `nextLevelId` needs to open the level after it. */
  correctToUnlock?: number;
  /** Present only once accuracy is steady: this round's pace against the child's own earlier pace. */
  speed?: { roundMedianMs: number; previousMedianMs: number };
}

export interface DrillLevelProgress {
  id: string;
  tier: number;
  tierName: string;
  name: string;
  isExtension: boolean;
  isUnlocked: boolean;
  isPassed: boolean;
  bestStars: 0 | 1 | 2 | 3;
  roundsPlayed: number;
}

export interface DrillProgress {
  levels: DrillLevelProgress[];
  recommendedLevelId: string;
  /** Unprompted right answers the next round of `recommendedLevelId` needs to open the level after it. */
  correctToUnlock?: number;
  totalStars: number;
  reviewCount: number;
}

export interface DrillLesson {
  levelId: string;
  levelName: string;
  text: string;
  example: DrillQuestion;
  practice: DrillQuestion;
}

/**
 * Swaps the question two (or three) places ahead for the missed one's similar
 * question, so the round stays the same length.
 */
export function placeRetry(
  queue: ReadonlyArray<DrillRoundQuestion | DrillQuestion>,
  missedIndex: number,
): Array<DrillRoundQuestion | DrillQuestion> {
  const next = [...queue];
  const missed = next[missedIndex];
  if (!missed || !('similar' in missed)) return next;
  for (const target of [missedIndex + 2, missedIndex + 3]) {
    const slot = next[target];
    if (slot && 'similar' in slot) {
      next[target] = missed.similar;
      break;
    }
  }
  return next;
}
