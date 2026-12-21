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
