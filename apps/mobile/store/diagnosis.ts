import { create } from 'zustand';
import type {
  DiagnosisDetail,
  ErrorType,
  KnowledgePoint,
  ProbeOutcome,
  VariantOutcome,
} from '@syq/shared';
import { api, ApiError } from '../lib/api';

const POLL_MS = 2000;

interface DiagnosisState {
  detail: DiagnosisDetail | null;
  candidates: KnowledgePoint[];
  error: string | null;
  /** Creates (or reuses, on 409) the session for a wrong record; returns its id. */
  start: (wrongRecordId: string) => Promise<string>;
  /** Loads the session and polls while the agent is running. */
  watch: (sessionId: string) => void;
  /** Stops polling; call on unmount. */
  unwatch: () => void;
  submitProbe: (probeId: string, outcome: ProbeOutcome, parentNote?: string) => Promise<void>;
  correct: (body: { knowledgePointId?: string; errorType?: ErrorType }) => Promise<void>;
  markVariant: (variantId: string, outcome: VariantOutcome) => Promise<void>;
  /** Re-runs diagnosis for the same wrong record after a failure. */
  retry: () => Promise<string | null>;
}

let timer: ReturnType<typeof setTimeout> | null = null;
// Bumped on every watch/unwatch so a stale in-flight poll cannot reschedule.
let generation = 0;

const message = (err: unknown): string => (err instanceof ApiError ? err.message : String(err));

export const useDiagnosisStore = create<DiagnosisState>((set, get) => {
  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const load = async (sessionId: string, gen: number): Promise<void> => {
    try {
      const detail = await api.getDiagnosis(sessionId);
      if (gen !== generation) return;
      set({ detail, error: null });
      if (detail.session.status === 'running') {
        timer = setTimeout(() => void load(sessionId, gen), POLL_MS);
      } else if (get().candidates.length === 0) {
        set({ candidates: await api.diagnosisCandidates(sessionId) });
      }
    } catch (err) {
      if (gen === generation) set({ error: message(err) });
    }
  };

  const refresh = async (sessionId: string): Promise<void> => {
    clearTimer();
    generation += 1;
    await load(sessionId, generation);
  };

  return {
    detail: null,
    candidates: [],
    error: null,

    start: async (wrongRecordId) => (await api.startDiagnosis(wrongRecordId)).sessionId,

    watch: (sessionId) => {
      clearTimer();
      generation += 1;
      set({ detail: null, candidates: [], error: null });
      void load(sessionId, generation);
    },

    unwatch: () => {
      clearTimer();
      generation += 1;
    },

    submitProbe: async (probeId, outcome, parentNote) => {
      const id = get().detail?.session.id;
      if (!id) return;
      try {
        await api.answerProbe(id, {
          probeId,
          outcome,
          ...(parentNote ? { parentNote } : {}),
        });
        // Answering the last probe flips the session back to running; refresh restarts polling.
        await refresh(id);
      } catch (err) {
        set({ error: message(err) });
      }
    },

    correct: async (body) => {
      const id = get().detail?.session.id;
      if (!id) return;
      try {
        set({ detail: await api.correctDiagnosis(id, body), error: null });
      } catch (err) {
        set({ error: message(err) });
      }
    },

    markVariant: async (variantId, outcome) => {
      const id = get().detail?.session.id;
      if (!id) return;
      try {
        await api.answerVariant(id, variantId, outcome);
        await refresh(id);
      } catch (err) {
        set({ error: message(err) });
      }
    },

    retry: async () => {
      const wrongRecordId = get().detail?.session.wrongRecordId;
      if (!wrongRecordId) return null;
      try {
        return (await api.startDiagnosis(wrongRecordId)).sessionId;
      } catch (err) {
        set({ error: message(err) });
        return null;
      }
    },
  };
});
