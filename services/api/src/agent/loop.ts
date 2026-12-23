import { readFileSync } from 'node:fs';
import type { DB } from '../db/connection.js';
import { toDiagnosableRecord, type DiagnosableWrongRecord, type WrongRow } from '../db/wrong-records.js';
import { loadImage } from '../images/store.js';
import { formatLlmClientError } from '../llm/errors.js';
import type { ChatMessage, ContentPart } from '../llm/providers/openai-compat.js';
import { buildAgentInstructions } from './instructions.js';
import {
  appendStep,
  countAssistantSteps,
  listSteps,
  type AssistantPayload,
  type ParentInputPayload,
  type ToolPayload,
} from './steps.js';
import { toolRegistry, toolSpecs } from './tools/index.js';
import type { AgentProvider, Logger, ToolContext } from './types.js';

/** Model calls per session, counted across pauses. */
export const MAX_AGENT_TURNS = 8;

const OUTCOME_LABEL: Record<string, string> = { got_it: '答对了', partial: '部分答对', no: '没答出来' };

const NUDGE = '请通过调用工具继续。如果已经完成，请调用 finish。';

export interface LoopDeps {
  db: DB;
  provider: AgentProvider;
  log?: Logger | undefined;
}

interface SessionRow {
  id: string;
  student_id: string;
  wrong_record_id: string;
}

function fail(db: DB, sessionId: string, message: string): void {
  db.prepare(
    `UPDATE diagnosis_sessions
     SET status = 'failed', error_message = ?, completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
  ).run(message, sessionId);
}

function imagePart(db: DB, record: DiagnosableWrongRecord): ContentPart | null {
  if (!record.imageId) return null;
  const img = loadImage(db, record.imageId);
  if (!img) return null;
  const data = readFileSync(img.path).toString('base64');
  return { type: 'image_url', image_url: { url: `data:${img.mime};base64,${data}` } };
}

function describeQuestion(r: DiagnosableWrongRecord, hasImage: boolean): string {
  const photo = hasImage ? '（题目照片附在下方，题干文字可能是 OCR 预填，以照片为准）' : '';
  return `请诊断这道错题${photo}：${r.prompt || '（无文字题干）'}\n先调用 get_learning_context。`;
}

/**
 * The transcript is rebuilt from agent_steps on every turn, so a paused or
 * restarted session needs no in-memory state. The photo is re-read from the
 * image store each time rather than stored in a step.
 */
export function rebuildMessages(
  db: DB,
  sessionId: string,
  record: DiagnosableWrongRecord,
  student: { grade: number; term: 'first' | 'second' },
): ChatMessage[] {
  const photo = imagePart(db, record);
  const intro = describeQuestion(record, photo !== null);
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: buildAgentInstructions({
        grade: student.grade,
        term: student.term,
        subject: record.subject,
      }),
    },
    {
      role: 'user',
      content: photo ? [{ type: 'text', text: intro }, photo] : intro,
    },
  ];

  for (const step of listSteps(db, sessionId)) {
    if (step.role === 'assistant') {
      const p = JSON.parse(step.payload) as AssistantPayload;
      messages.push({
        role: 'assistant',
        content: p.content,
        ...(p.toolCalls.length > 0
          ? {
              tool_calls: p.toolCalls.map((c) => ({
                id: c.id,
                type: 'function' as const,
                function: { name: c.name, arguments: c.arguments },
              })),
            }
          : {}),
      });
    } else if (step.role === 'tool') {
      const p = JSON.parse(step.payload) as ToolPayload;
      messages.push({ role: 'tool', tool_call_id: p.toolCallId, content: p.content });
    } else if (step.role === 'parent_input') {
      // Answers the pending ask_parent call, so it goes back as that call's tool result.
      const p = JSON.parse(step.payload) as ParentInputPayload;
      messages.push({
        role: 'tool',
        tool_call_id: p.toolCallId,
        content: JSON.stringify(
          p.answers.map((a) => ({
            question: a.question,
            result: OUTCOME_LABEL[a.outcome] ?? a.outcome,
            ...(a.parentNote ? { parentNote: a.parentNote } : {}),
          })),
        ),
      });
    } else {
      messages.push({ role: 'user', content: NUDGE });
    }
  }
  return messages;
}

function parseArguments(raw: string): { ok: true; value: unknown } | { ok: false } {
  if (raw.trim() === '') return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false };
  }
}

/**
 * Drive one session until it completes, pauses for the parent, or fails.
 * Never throws: failures land on the session row, because the caller runs
 * this in the background with nobody to catch.
 */
export async function runDiagnosis(deps: LoopDeps, sessionId: string): Promise<void> {
  const { db, provider, log } = deps;
  try {
    const session = db
      .prepare('SELECT id, student_id, wrong_record_id FROM diagnosis_sessions WHERE id = ?')
      .get(sessionId) as SessionRow | undefined;
    if (!session) return;
    const wrongRow = db
      .prepare('SELECT * FROM wrong_records WHERE id = ?')
      .get(session.wrong_record_id) as WrongRow | undefined;
    const student = db
      .prepare('SELECT grade, term FROM students WHERE id = ?')
      .get(session.student_id) as { grade: number; term: 'first' | 'second' } | undefined;
    if (!wrongRow || !student) {
      fail(db, sessionId, '错题或学生记录不存在');
      return;
    }
    const wrongRecord = toDiagnosableRecord(wrongRow);
    if (!wrongRecord) {
      fail(db, sessionId, '该学科暂不支持诊断');
      return;
    }
    const ctx: ToolContext = {
      db,
      provider,
      session: { id: session.id, studentId: session.student_id, wrongRecordId: wrongRow.id },
      student,
      wrongRecord,
      log,
    };

    for (;;) {
      if (countAssistantSteps(db, sessionId) >= MAX_AGENT_TURNS) {
        fail(db, sessionId, `诊断步骤超过 ${MAX_AGENT_TURNS} 步仍未完成，已中止`);
        return;
      }

      const turn = await provider.runAgentTurn({
        messages: rebuildMessages(db, sessionId, wrongRecord, student),
        tools: toolSpecs,
      });

      // Parallel calls are cut to the first: each kept call must be answered by
      // a tool message, and the model can re-issue the rest next turn.
      const call = turn.toolCalls[0];
      appendStep(db, sessionId, 'assistant', {
        content: turn.content,
        toolCalls: call ? [call] : [],
      } satisfies AssistantPayload);

      if (!call) {
        appendStep(db, sessionId, 'nudge', { content: NUDGE });
        continue;
      }

      const tool = toolRegistry.get(call.name);
      const args = parseArguments(call.arguments);
      const outcome = !tool
        ? ({ type: 'error', content: `未知工具 "${call.name}"，可用：${[...toolRegistry.keys()].join(', ')}` } as const)
        : !args.ok
          ? ({ type: 'error', content: '参数不是合法的 JSON。' } as const)
          : await tool.invoke(ctx, args.value);

      if (outcome.type === 'suspend') {
        db.prepare("UPDATE diagnosis_sessions SET status = 'awaiting_parent' WHERE id = ?").run(sessionId);
        return;
      }

      appendStep(
        db,
        sessionId,
        'tool',
        { toolCallId: call.id, content: outcome.content } satisfies ToolPayload,
        call.name,
      );
      if (outcome.type === 'done') return;
    }
  } catch (err) {
    log?.error({ err, sessionId }, 'diagnosis loop failed');
    fail(db, sessionId, formatLlmClientError(err, '诊断'));
  }
}
