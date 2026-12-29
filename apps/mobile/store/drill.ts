import { create } from 'zustand';
import type { DrillAnswer, DrillQuestion, DrillRound } from '@syq/shared';

export interface FinishedRound {
  round: DrillRound;
  answers: DrillAnswer[];
  /** As actually asked, retries included. */
  asked: DrillQuestion[];
}

interface DrillState {
  finished: FinishedRound | null;
  finish: (finished: FinishedRound) => void;
}

// Held outside the screens so a failed submit can be retried without losing the round.
export const useDrillStore = create<DrillState>((set) => ({
  finished: null,
  finish: (finished) => set({ finished }),
}));
