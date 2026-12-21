import { nanoid } from 'nanoid';
import type { AssessmentSource, DiagnosedBy, ErrorType, Subject } from '@syq/shared';
import { computeMastery, type Evidence } from '../learning/mastery.js';
import type { DB } from './connection.js';

export interface AssessmentInput {
  studentId: string;
  knowledgePointId: string;
  subject: Subject;
  source: AssessmentSource;
  wrongRecordId?: string | null;
  questionType: string;
  prompt: string;
  givenAnswer: string;
  expectedAnswer: string;
  isCorrect: boolean;
  independent?: boolean;
  hintCount?: number;
  difficulty?: 1 | 2 | 3;
  errorType?: ErrorType | null;
  evidence?: string;
  diagnosedBy: DiagnosedBy;
}

interface EvidenceRow {
  id: string;
  wrong_record_id: string | null;
  prompt: string;
  is_correct: number;
  independent: number;
  hint_count: number;
  difficulty: 1 | 2 | 3;
  source: AssessmentSource;
  diagnosed_by: DiagnosedBy;
  created_at: string;
}

export function toEvidence(r: EvidenceRow): Evidence {
  return {
    id: r.id,
    wrongRecordId: r.wrong_record_id,
    prompt: r.prompt,
    isCorrect: r.is_correct === 1,
    independent: r.independent === 1,
    hintCount: r.hint_count,
    difficulty: r.difficulty,
    source: r.source,
    diagnosedBy: r.diagnosed_by,
    createdAt: r.created_at,
  };
}

export const EVIDENCE_COLUMNS =
  'id, wrong_record_id, prompt, is_correct, independent, hint_count, difficulty, source, diagnosed_by, created_at';

/**
 * Insert one evidence row and refresh that knowledge point's mastery in the
 * same transaction. This (with recomputeMastery) is the only writer of
 * mastery_records.
 */
export function appendAssessment(db: DB, input: AssessmentInput, now: Date = new Date()): string {
  const id = nanoid(12);
  db.transaction(() => {
    db.prepare(
      `INSERT INTO assessment_records
       (id, student_id, knowledge_point_id, subject, source, wrong_record_id, question_type, prompt,
        given_answer, expected_answer, is_correct, independent, hint_count, difficulty, error_type,
        evidence, diagnosed_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.studentId,
      input.knowledgePointId,
      input.subject,
      input.source,
      input.wrongRecordId ?? null,
      input.questionType,
      input.prompt,
      input.givenAnswer,
      input.expectedAnswer,
      input.isCorrect ? 1 : 0,
      input.independent === false ? 0 : 1,
      input.hintCount ?? 0,
      input.difficulty ?? 2,
      input.errorType ?? null,
      input.evidence ?? '',
      input.diagnosedBy,
      now.toISOString(),
    );
    recomputeMastery(db, input.studentId, input.knowledgePointId, now);
  })();
  return id;
}

/** Rebuild one mastery row from the evidence log. Drops the row if no evidence remains. */
export function recomputeMastery(
  db: DB,
  studentId: string,
  knowledgePointId: string,
  now: Date = new Date(),
): void {
  const rows = db
    .prepare(
      `SELECT ${EVIDENCE_COLUMNS} FROM assessment_records
       WHERE student_id = ? AND knowledge_point_id = ?`,
    )
    .all(studentId, knowledgePointId) as EvidenceRow[];

  if (rows.length === 0) {
    db.prepare('DELETE FROM mastery_records WHERE student_id = ? AND knowledge_point_id = ?').run(
      studentId,
      knowledgePointId,
    );
    return;
  }

  const m = computeMastery(rows.map(toEvidence), now);
  db.prepare(
    `INSERT INTO mastery_records
     (student_id, knowledge_point_id, mastery_score, confidence, evidence_count, last_assessment_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(student_id, knowledge_point_id) DO UPDATE SET
       mastery_score = excluded.mastery_score,
       confidence = excluded.confidence,
       evidence_count = excluded.evidence_count,
       last_assessment_id = excluded.last_assessment_id,
       updated_at = excluded.updated_at`,
  ).run(studentId, knowledgePointId, m.score, m.confidence, m.evidenceCount, m.lastAssessmentId, now.toISOString());
}
