import type { Term } from './student.js';
import type { Subject } from './wrong-record.js';

export interface KnowledgePoint {
  id: string;
  subject: Subject;
  grade: number | null;
  term: Term | null;
  name: string;
  parentId: string | null;
  description: string;
  sortIndex: number;
}

export type AssessmentSource = 'practice' | 'homework' | 'manual' | 'variant' | 'probe';

export type ErrorType =
  | 'concept'
  | 'method'
  | 'reasoning'
  | 'calculation'
  | 'reading'
  | 'transfer'
  | 'unknown';

export type DiagnosedBy = 'rule' | 'llm' | 'parent';

/** Append-only evidence of one answer against one knowledge point. */
export interface AssessmentRecord {
  id: string;
  studentId: string;
  knowledgePointId: string;
  subject: Subject;
  source: AssessmentSource;
  wrongRecordId: string | null;
  questionType: string;
  prompt: string;
  givenAnswer: string;
  expectedAnswer: string;
  isCorrect: boolean;
  /** Answered without adult help. */
  independent: boolean;
  hintCount: number;
  difficulty: 1 | 2 | 3;
  errorType: ErrorType | null;
  evidence: string;
  diagnosedBy: DiagnosedBy;
  createdAt: string;
}

/** Program-computed from assessments; never written by an LLM or the client. */
export interface MasteryRecord {
  studentId: string;
  knowledgePointId: string;
  /** 0-100 */
  masteryScore: number;
  /** 0-1, grows with evidence count. */
  confidence: number;
  evidenceCount: number;
  lastAssessmentId: string | null;
  updatedAt: string;
}

/** green >=80, amber 60-79, red <60; unassessed = no evidence yet. */
export type MasteryLevel = 'green' | 'amber' | 'red' | 'unassessed';

export interface ProfileTrendPoint {
  /** UTC date, YYYY-MM-DD. Only days with evidence appear. */
  date: string;
  /** Mastery as of the end of that day. */
  score: number;
  evidenceCount: number;
}

export interface ProfileNode {
  id: string;
  name: string;
  grade: number | null;
  term: Term | null;
  description: string;
  /** Null when unassessed. */
  masteryScore: number | null;
  confidence: number;
  level: MasteryLevel;
  evidenceCount: number;
  /** Last 30 days, subtree evidence pooled. */
  trend: ProfileTrendPoint[];
  children: ProfileNode[];
}

export interface StudentProfile {
  studentId: string;
  subject: Subject;
  generatedAt: string;
  roots: ProfileNode[];
}
