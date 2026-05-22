export interface WrongAnswer {
  id: string;
  studentId: string;
  charId: string;
  missCount: number;
  lastMissedAt: string;
  lastReviewedAt: string | null;
  resolvedAt: string | null;
  nextReviewAt: string;
}
