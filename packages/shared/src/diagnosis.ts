import type { ErrorType } from './learning.js';
import type { Subject } from './wrong-record.js';

export type DiagnosisStatus = 'running' | 'awaiting_parent' | 'completed' | 'failed';

/** How the child did on a question the parent read aloud. */
export type ProbeOutcome = 'got_it' | 'partial' | 'no';

export type VariantOutcome = 'correct' | 'wrong';

export interface DiagnosisSession {
  id: string;
  studentId: string;
  wrongRecordId: string;
  status: DiagnosisStatus;
  knowledgePointId: string | null;
  errorType: ErrorType | null;
  confidence: number | null;
  parentSummary: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface DiagnosisProbe {
  id: string;
  sessionId: string;
  question: string;
  purpose: string;
  outcome: ProbeOutcome | null;
  parentNote: string | null;
  answeredAt: string | null;
}

export interface VariantExercise {
  id: string;
  sessionId: string;
  wrongRecordId: string;
  questionType: string;
  prompt: string;
  expectedAnswer: string;
  difficulty: 1 | 2 | 3;
  outcome: VariantOutcome | null;
  answeredAt: string | null;
}

/** One line of the agent's history, trimmed for display. */
export interface DiagnosisTrajectoryStep {
  seq: number;
  role: 'assistant' | 'tool' | 'parent_input' | 'nudge';
  toolName: string | null;
  summary: string;
  createdAt: string;
}

/** Latest parent override; the agent's own conclusion on the session is never edited. */
export interface DiagnosisParentCorrection {
  knowledgePointId: string;
  errorType: ErrorType | null;
  createdAt: string;
}

export interface DiagnosisDetail {
  session: DiagnosisSession;
  subject: Subject;
  probes: DiagnosisProbe[];
  variants: VariantExercise[];
  trajectory: DiagnosisTrajectoryStep[];
  parentCorrection: DiagnosisParentCorrection | null;
}

export interface CreateDiagnosisResponse {
  sessionId: string;
}
