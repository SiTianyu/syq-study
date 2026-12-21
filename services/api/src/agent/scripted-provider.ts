// Test double for the diagnosis loop: replays a fixed list of model turns.
// Lives beside the loop (not in a test file) because loop, tool and route
// tests all need it.
import { nanoid } from 'nanoid';
import type { DB } from '../db/connection.js';
import type { ChatMessage, ToolCompletion, ToolSpec } from '../llm/providers/openai-compat.js';
import type { SimilarQuestions } from '../llm/types.js';
import type { AgentProvider } from './types.js';

export type ScriptedTurn =
  | { tool: string; args: unknown }
  | { tool: string; rawArguments: string }
  | { content: string }
  | { error: Error };

export class ScriptedProvider implements AgentProvider {
  readonly calls: Array<{ messages: ChatMessage[]; tools: ToolSpec[] }> = [];
  private next = 0;

  constructor(
    private readonly script: ScriptedTurn[],
    private readonly variants: SimilarQuestions = { questions: [] },
  ) {}

  async runAgentTurn(input: { messages: ChatMessage[]; tools: ToolSpec[] }): Promise<ToolCompletion> {
    this.calls.push(input);
    const turn = this.script[this.next++];
    if (!turn) throw new Error('ScriptedProvider: script exhausted');
    if ('error' in turn) throw turn.error;
    if ('content' in turn) return { content: turn.content, toolCalls: [] };
    const args = 'rawArguments' in turn ? turn.rawArguments : JSON.stringify(turn.args);
    return { content: null, toolCalls: [{ id: `call_${this.next}`, name: turn.tool, arguments: args }] };
  }

  async generateSimilar(): Promise<SimilarQuestions> {
    return this.variants;
  }
}

export const CHILD_NAME = '小测试名';

/** One student + one wrong record. Ids are random so the process-wide variant cache never collides. */
export function seedWrongRecord(
  db: DB,
  opts: {
    subject?: 'chinese' | 'math';
    grade?: number;
    prompt?: string;
    expectedAnswer?: string;
    givenAnswer?: string;
    questionType?: string;
    imageId?: string;
  } = {},
): { studentId: string; wrongRecordId: string } {
  const studentId = `stu-${nanoid(6)}`;
  const wrongRecordId = `wr-${nanoid(6)}`;
  db.prepare('INSERT INTO students (id, name, age, grade, term) VALUES (?, ?, 7, ?, ?)').run(
    studentId,
    CHILD_NAME,
    opts.grade ?? 1,
    'first',
  );
  db.prepare(
    `INSERT INTO wrong_records (id, student_id, source, subject, question_type, title, prompt, given_answer, expected_answer, image_id)
     VALUES (?, ?, 'homework', ?, ?, 't', ?, ?, ?, ?)`,
  ).run(
    wrongRecordId,
    studentId,
    opts.subject ?? 'math',
    opts.questionType ?? 'oral-calc',
    opts.prompt ?? '8+5=□',
    opts.givenAnswer ?? '12',
    opts.expectedAnswer ?? '13',
    opts.imageId ?? null,
  );
  return { studentId, wrongRecordId };
}

export function newSession(db: DB, studentId: string, wrongRecordId: string): string {
  const id = `ds-${nanoid(6)}`;
  db.prepare(
    "INSERT INTO diagnosis_sessions (id, student_id, wrong_record_id, status) VALUES (?, ?, ?, 'running')",
  ).run(id, studentId, wrongRecordId);
  return id;
}
