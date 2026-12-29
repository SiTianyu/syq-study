import type { KnowledgePoint, Subject } from '@syq/shared';
import type { DB } from '../db/connection.js';

interface KpRow {
  id: string;
  subject: Subject;
  grade: number | null;
  term: 'first' | 'second' | null;
  name: string;
  parent_id: string | null;
  description: string;
  sort_index: number;
}

export function toKnowledgePoint(r: KpRow): KnowledgePoint {
  return {
    id: r.id,
    subject: r.subject,
    grade: r.grade,
    term: r.term,
    name: r.name,
    parentId: r.parent_id,
    description: r.description,
    sortIndex: r.sort_index,
  };
}

export function getKnowledgePoint(db: DB, id: string): KnowledgePoint | null {
  const row = db.prepare('SELECT * FROM knowledge_points WHERE id = ?').get(id) as KpRow | undefined;
  return row ? toKnowledgePoint(row) : null;
}

/** Leaf knowledge points of the student's grade: the only ids the agent may diagnose against. */
export function candidateKnowledgePoints(db: DB, subject: Subject, grade: number): KnowledgePoint[] {
  const rows = db
    .prepare(
      `SELECT * FROM knowledge_points kp
       WHERE kp.subject = ? AND kp.grade = ? AND kp.parent_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM knowledge_points c WHERE c.parent_id = kp.id)
       ORDER BY kp.sort_index`,
    )
    .all(subject, grade) as KpRow[];
  return rows.map(toKnowledgePoint);
}

/**
 * Candidates for diagnosing one wrong record. The question's own grade (from the
 * rule assessment written when it was recorded) beats the student's: a grade-2
 * child can miss a grade-3 question.
 */
export function candidatesForWrongRecord(
  db: DB,
  wrongRecord: { id: string; subject: Subject },
  studentGrade: number,
): KnowledgePoint[] {
  const rule = db
    .prepare(
      `SELECT kp.grade FROM assessment_records a
       JOIN knowledge_points kp ON kp.id = a.knowledge_point_id
       WHERE a.wrong_record_id = ? AND a.diagnosed_by = 'rule' AND kp.grade IS NOT NULL
       ORDER BY a.created_at, a.rowid LIMIT 1`,
    )
    .get(wrongRecord.id) as { grade: number } | undefined;
  return candidateKnowledgePoints(db, wrongRecord.subject, rule?.grade ?? studentGrade);
}
