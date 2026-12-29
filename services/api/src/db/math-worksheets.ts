import { nanoid } from 'nanoid';
import type {
  MathDifficulty,
  MathGrade,
  MathMarkOutcome,
  MathQuestionOrigin,
  MathWorksheet,
  MathWorksheetItem,
  MathWorksheetSummary,
} from '@syq/shared';
import type { GeneratedQuestion } from '../math/topics/index.js';
import type { DB } from './connection.js';

interface SummaryRow {
  id: string;
  student_id: string;
  title: string;
  grade: MathGrade;
  created_at: string;
  item_count: number;
  marked_count: number;
}

interface ItemRow {
  id: string;
  worksheet_id: string;
  seq: number;
  knowledge_point_id: string;
  topic_name: string;
  origin: MathQuestionOrigin;
  prompt: string;
  expected_answer: string;
  solution: string;
  difficulty: MathDifficulty;
  needs_review: number;
  outcome: MathMarkOutcome | null;
  marked_at: string | null;
  wrong_record_id: string | null;
}

const SUMMARY_SQL = `SELECT w.id, w.student_id, w.title, w.grade, w.created_at,
    COUNT(i.id) AS item_count, COUNT(i.outcome) AS marked_count
  FROM math_worksheets w LEFT JOIN math_worksheet_items i ON i.worksheet_id = w.id`;

const toSummary = (r: SummaryRow): MathWorksheetSummary => ({
  id: r.id,
  studentId: r.student_id,
  title: r.title,
  grade: r.grade,
  createdAt: r.created_at,
  itemCount: r.item_count,
  markedCount: r.marked_count,
});

const toItem = (r: ItemRow): MathWorksheetItem => ({
  id: r.id,
  worksheetId: r.worksheet_id,
  seq: r.seq,
  knowledgePointId: r.knowledge_point_id,
  topicName: r.topic_name,
  origin: r.origin,
  prompt: r.prompt,
  expectedAnswer: r.expected_answer,
  solution: r.solution,
  difficulty: r.difficulty,
  needsReview: r.needs_review === 1,
  outcome: r.outcome,
  markedAt: r.marked_at,
  wrongRecordId: r.wrong_record_id,
});

export function listWorksheets(db: DB, studentId: string): MathWorksheetSummary[] {
  const rows = db
    .prepare(`${SUMMARY_SQL} WHERE w.student_id = ? GROUP BY w.id ORDER BY w.created_at DESC, w.rowid DESC`)
    .all(studentId) as SummaryRow[];
  return rows.map(toSummary);
}

export function loadWorksheet(db: DB, id: string): MathWorksheet | null {
  const summary = db.prepare(`${SUMMARY_SQL} WHERE w.id = ? GROUP BY w.id`).get(id) as SummaryRow | undefined;
  if (!summary) return null;
  const items = db
    .prepare(
      `SELECT i.*, k.name AS topic_name FROM math_worksheet_items i
       JOIN knowledge_points k ON k.id = i.knowledge_point_id
       WHERE i.worksheet_id = ? ORDER BY i.seq`,
    )
    .all(id) as ItemRow[];
  return { ...toSummary(summary), items: items.map(toItem) };
}

/** Generated questions for the question bank; unreviewed ones have unchecked answers, so they stay out. */
export function listBankItems(db: DB, studentId: string): MathWorksheetItem[] {
  const rows = db
    .prepare(
      `SELECT i.*, k.name AS topic_name FROM math_worksheet_items i
       JOIN math_worksheets w ON w.id = i.worksheet_id
       JOIN knowledge_points k ON k.id = i.knowledge_point_id
       WHERE w.student_id = ? AND i.needs_review = 0
       ORDER BY w.created_at DESC, w.rowid DESC, i.seq`,
    )
    .all(studentId) as ItemRow[];
  return rows.map(toItem);
}

export interface DraftItem extends GeneratedQuestion {
  knowledgePointId: string;
  origin: MathQuestionOrigin;
  difficulty: MathDifficulty;
}

/** Items are numbered in array order. LLM-written ones start out awaiting review. */
export function insertWorksheet(
  db: DB,
  worksheet: { studentId: string; title: string; grade: MathGrade },
  items: readonly DraftItem[],
): string {
  const id = nanoid(12);
  const insertItem = db.prepare(
    `INSERT INTO math_worksheet_items
     (id, worksheet_id, seq, knowledge_point_id, origin, prompt, expected_answer, solution, difficulty, needs_review)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    db.prepare('INSERT INTO math_worksheets (id, student_id, title, grade) VALUES (?, ?, ?, ?)').run(
      id,
      worksheet.studentId,
      worksheet.title,
      worksheet.grade,
    );
    items.forEach((item, index) => {
      insertItem.run(
        nanoid(12),
        id,
        index + 1,
        item.knowledgePointId,
        item.origin,
        item.prompt,
        item.expectedAnswer,
        item.solution,
        item.difficulty,
        item.origin === 'llm' ? 1 : 0,
      );
    });
  })();
  return id;
}
