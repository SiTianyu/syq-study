import type { z } from 'zod';
import type { DiagnosableWrongRecord } from '../db/wrong-records.js';
import type { DB } from '../db/connection.js';
import type { LlmProvider } from '../llm/index.js';

/** The slice of LlmProvider the agent needs; tests pass a scripted fake. */
export type AgentProvider = Pick<LlmProvider, 'runAgentTurn' | 'generateSimilar'>;

export interface Logger {
  info: (obj: object, msg: string) => void;
  error: (obj: object, msg: string) => void;
}

export interface ToolContext {
  db: DB;
  provider: AgentProvider;
  session: { id: string; studentId: string; wrongRecordId: string };
  /** Deliberately no name: the model never sees who the child is. */
  student: { grade: number; term: 'first' | 'second' };
  wrongRecord: DiagnosableWrongRecord;
  log?: Logger | undefined;
}

export type ToolOutcome =
  /** Result fed back to the model. */
  | { type: 'ok'; content: string }
  /** Recoverable mistake by the model; fed back so it can retry. */
  | { type: 'error'; content: string }
  /** Pause the loop until the parent answers (status awaiting_parent). */
  | { type: 'suspend' }
  /** The tool ended the session itself (finish). */
  | { type: 'done'; content: string };

export interface AgentTool<A> {
  name: string;
  description: string;
  parameters: z.ZodType<A, z.ZodTypeDef, unknown>;
  run(ctx: ToolContext, args: A): ToolOutcome | Promise<ToolOutcome>;
}
