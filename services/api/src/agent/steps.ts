import { nanoid } from 'nanoid';
import type { DB } from '../db/connection.js';

export type StepRole = 'assistant' | 'tool' | 'parent_input' | 'nudge';

export interface StepRow {
  seq: number;
  role: StepRole;
  tool_name: string | null;
  payload: string;
  created_at: string;
}

export function appendStep(
  db: DB,
  sessionId: string,
  role: StepRole,
  payload: unknown,
  toolName: string | null = null,
): number {
  const next = db
    .prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM agent_steps WHERE session_id = ?')
    .get(sessionId) as { seq: number };
  db.prepare(
    'INSERT INTO agent_steps (id, session_id, seq, role, tool_name, payload) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(nanoid(12), sessionId, next.seq, role, toolName, JSON.stringify(payload));
  return next.seq;
}

export function listSteps(db: DB, sessionId: string): StepRow[] {
  return db
    .prepare(
      'SELECT seq, role, tool_name, payload, created_at FROM agent_steps WHERE session_id = ? ORDER BY seq',
    )
    .all(sessionId) as StepRow[];
}

export function countAssistantSteps(db: DB, sessionId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM agent_steps WHERE session_id = ? AND role = 'assistant'")
    .get(sessionId) as { n: number };
  return row.n;
}

export interface AssistantPayload {
  content: string | null;
  toolCalls: Array<{ id: string; name: string; arguments: string }>;
}
export interface ToolPayload {
  toolCallId: string;
  content: string;
}
export interface ParentInputPayload {
  toolCallId: string;
  answers: Array<{
    probeId: string;
    question: string;
    outcome: string;
    parentNote: string | null;
  }>;
}
