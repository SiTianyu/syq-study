import type { AssessmentSource, DiagnosedBy, MasteryLevel } from '@syq/shared';

/** The slice of an assessment row that mastery depends on. */
export interface Evidence {
  id: string;
  wrongRecordId: string | null;
  prompt: string;
  isCorrect: boolean;
  independent: boolean;
  hintCount: number;
  difficulty: 1 | 2 | 3;
  source: AssessmentSource;
  diagnosedBy: DiagnosedBy;
  /** ISO-8601 (or sqlite `YYYY-MM-DD HH:MM:SS`, read as UTC). */
  createdAt: string;
}

export interface MasteryResult {
  score: number;
  confidence: number;
  evidenceCount: number;
  lastAssessmentId: string | null;
}

export const EVIDENCE_WINDOW = 20;
export const HALF_LIFE_DAYS = 14;
export const CONFIDENCE_FULL_AT = 8;

const DIFFICULTY_FACTOR = { 1: 0.8, 2: 1, 3: 1.2 } as const;
const DAY_MS = 24 * 60 * 60 * 1000;

export function parseTimestamp(raw: string): number {
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`;
  return Date.parse(iso);
}

export function evidenceScore(e: Pick<Evidence, 'isCorrect' | 'hintCount'>): number {
  if (!e.isCorrect) return 0;
  return e.hintCount > 0 ? 50 : 100;
}

export function timeDecay(createdAt: string, now: Date): number {
  const ageDays = Math.max(0, (now.getTime() - parseTimestamp(createdAt)) / DAY_MS);
  return 0.5 ** (ageDays / HALF_LIFE_DAYS);
}

export function evidenceWeight(e: Evidence, now: Date): number {
  return (
    DIFFICULTY_FACTOR[e.difficulty] *
    (e.independent ? 1 : 0.6) *
    (e.source === 'variant' ? 1.2 : 1) *
    timeDecay(e.createdAt, now)
  );
}

const DIAGNOSER_RANK: Record<DiagnosedBy, number> = { rule: 0, llm: 1, parent: 2 };

/**
 * Per wrong_record_id + prompt, only the highest-ranked diagnoser counts
 * (parent > llm > rule), so the agent's diagnosis supersedes the capture-time
 * row instead of counting the same miss twice. Superseded rows stay stored;
 * only the computation skips them.
 */
export function applyDiagnosisOverrides(rows: readonly Evidence[]): Evidence[] {
  const key = (e: Evidence) => `${e.wrongRecordId}\u0000${e.prompt}`;
  const best = new Map<string, number>();
  for (const e of rows) {
    if (e.wrongRecordId === null) continue;
    best.set(key(e), Math.max(best.get(key(e)) ?? 0, DIAGNOSER_RANK[e.diagnosedBy]));
  }
  return rows.filter(
    (e) => e.wrongRecordId === null || DIAGNOSER_RANK[e.diagnosedBy] === best.get(key(e)),
  );
}

export function computeMastery(rows: readonly Evidence[], now: Date): MasteryResult {
  const latest = applyDiagnosisOverrides(rows)
    .map((e) => ({ e, t: parseTimestamp(e.createdAt) }))
    // Same-instant ties fall back to id so the result is deterministic.
    .sort((a, b) => b.t - a.t || (a.e.id < b.e.id ? 1 : -1))
    .slice(0, EVIDENCE_WINDOW)
    .map(({ e }) => e);

  if (latest.length === 0) {
    return { score: 0, confidence: 0, evidenceCount: 0, lastAssessmentId: null };
  }

  let weighted = 0;
  let totalWeight = 0;
  for (const e of latest) {
    const w = evidenceWeight(e, now);
    weighted += w * evidenceScore(e);
    totalWeight += w;
  }

  return {
    score: totalWeight === 0 ? 0 : Math.round((weighted / totalWeight) * 10) / 10,
    confidence: Math.min(1, latest.length / CONFIDENCE_FULL_AT),
    evidenceCount: latest.length,
    lastAssessmentId: latest[0]!.id,
  };
}

export function masteryLevel(score: number): Exclude<MasteryLevel, 'unassessed'> {
  if (score >= 80) return 'green';
  if (score >= 60) return 'amber';
  return 'red';
}
