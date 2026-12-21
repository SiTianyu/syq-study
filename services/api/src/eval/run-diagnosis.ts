// Manual accuracy check for the diagnosis agent. Not a vitest test: it calls a
// real model (costs money). `pnpm eval:diagnosis` uses LLM_PROVIDER;
// `pnpm eval:diagnosis --dry` uses a scripted fake to exercise the plumbing only.
import type { ErrorType } from '@syq/shared';
import { runDiagnosis } from '../agent/loop.js';
import { newSession, ScriptedProvider, seedWrongRecord, type ScriptedTurn } from '../agent/scripted-provider.js';
import { listSteps, type AssistantPayload } from '../agent/steps.js';
import type { AgentProvider } from '../agent/types.js';
import { openInMemory, type DB } from '../db/connection.js';
import { getProvider } from '../llm/index.js';
import { loadCases, type DiagnosisCase } from './diagnosis-cases.js';

const KP_TARGET = 0.8;
const ERROR_TARGET = 0.6;
const dry = process.argv.includes('--dry');

/** Neutral parent: every probe is answered "partial" so the agent gets no free signal. */
function autoAnswerProbes(db: DB, sessionId: string): boolean {
  const open = db
    .prepare('SELECT id, question FROM diagnosis_probes WHERE session_id = ? AND outcome IS NULL')
    .all(sessionId) as Array<{ id: string; question: string }>;
  if (open.length === 0) return false;
  const steps = listSteps(db, sessionId);
  const lastAssistant = [...steps].reverse().find((s) => s.role === 'assistant');
  const toolCallId = (JSON.parse(lastAssistant?.payload ?? '{"toolCalls":[]}') as AssistantPayload).toolCalls[0]?.id;
  db.transaction(() => {
    db.prepare(
      "UPDATE diagnosis_probes SET outcome = 'partial', answered_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE session_id = ? AND outcome IS NULL",
    ).run(sessionId);
    db.prepare(
      "UPDATE diagnosis_sessions SET status = 'running' WHERE id = ?",
    ).run(sessionId);
  })();
  // Same shape the probes route appends, so rebuildMessages replays it.
  db.prepare(
    `INSERT INTO agent_steps (id, session_id, seq, role, tool_name, payload)
     VALUES (lower(hex(randomblob(6))), ?, (SELECT COALESCE(MAX(seq),0)+1 FROM agent_steps WHERE session_id = ?), 'parent_input', NULL, ?)`,
  ).run(
    sessionId,
    sessionId,
    JSON.stringify({
      toolCallId: toolCallId ?? '',
      answers: open.map((p) => ({ probeId: p.id, question: p.question, outcome: 'partial', parentNote: null })),
    }),
  );
  return true;
}

interface Result {
  c: DiagnosisCase;
  status: string;
  trajectory: string[];
  kp: string | null;
  errorType: ErrorType | null;
  error: string | null;
}

function dryProvider(c: DiagnosisCase): AgentProvider {
  const script: ScriptedTurn[] = [
    { tool: 'get_learning_context', args: {} },
    {
      tool: 'record_diagnosis',
      args: {
        knowledgePointId: c.expectedKnowledgePointId,
        errorType: c.expectedErrorType === 'unknown' ? 'concept' : c.expectedErrorType,
        confidence: 0.5,
        evidence: 'dry-run scripted',
      },
    },
    { tool: 'finish', args: { summary: 'dry-run 总结' } },
  ];
  return new ScriptedProvider(script);
}

async function runCase(c: DiagnosisCase, real: AgentProvider | null): Promise<Result> {
  const db = openInMemory();
  const { studentId, wrongRecordId } = seedWrongRecord(db, {
    subject: c.subject,
    grade: c.grade,
    prompt: c.prompt,
    expectedAnswer: c.expectedAnswer,
    givenAnswer: c.givenAnswer,
    questionType: c.questionType,
  });
  db.prepare('UPDATE students SET term = ? WHERE id = ?').run(c.term, studentId);
  const sessionId = newSession(db, studentId, wrongRecordId);
  const provider = real ?? dryProvider(c);

  // Bounded: each pause needs a probe answer, and the loop caps model calls anyway.
  for (let round = 0; round < 4; round++) {
    await runDiagnosis({ db, provider }, sessionId);
    if (!autoAnswerProbes(db, sessionId)) break;
  }

  const s = db.prepare('SELECT status, knowledge_point_id, error_type, error_message FROM diagnosis_sessions WHERE id = ?').get(
    sessionId,
  ) as { status: string; knowledge_point_id: string | null; error_type: ErrorType | null; error_message: string | null };
  const trajectory = listSteps(db, sessionId)
    .filter((x) => x.role === 'tool')
    .map((x) => x.tool_name ?? '?');
  const probes = listSteps(db, sessionId).filter((x) => x.role === 'parent_input').length;
  if (probes > 0) trajectory.push(`(parent x${probes})`);
  return {
    c,
    status: s.status,
    trajectory,
    kp: s.knowledge_point_id,
    errorType: s.error_type,
    error: s.error_message,
  };
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${((n / d) * 100).toFixed(0)}% (${n}/${d})`);

async function main(): Promise<void> {
  const cases = loadCases();
  const real = dry ? null : getProvider();
  console.log(`diagnosis eval: ${cases.length} cases, ${dry ? 'DRY (scripted provider)' : 'real provider'}`);

  const results: Result[] = [];
  for (const c of cases) {
    const r = await runCase(c, real);
    results.push(r);
    const kpOk = r.kp === c.expectedKnowledgePointId;
    const etOk = r.errorType === c.expectedErrorType;
    console.log(
      `${c.id} [${r.status}] steps=${r.trajectory.join('>') || '-'}\n` +
        `   kp   ${kpOk ? 'OK ' : 'XX '} got=${r.kp ?? '-'} want=${c.expectedKnowledgePointId}\n` +
        `   type ${etOk ? 'OK ' : 'XX '} got=${r.errorType ?? '-'} want=${c.expectedErrorType}` +
        (r.error ? `\n   error: ${r.error}` : ''),
    );
  }

  const kpHits = results.filter((r) => r.kp === r.c.expectedKnowledgePointId).length;
  const etHits = results.filter((r) => r.errorType === r.c.expectedErrorType).length;
  const completed = results.filter((r) => r.status === 'completed').length;
  console.log('\n--- summary ---');
  console.log(`completed:        ${pct(completed, results.length)}`);
  console.log(`knowledge point:  ${pct(kpHits, results.length)}  target >= ${KP_TARGET * 100}%`);
  console.log(`error type:       ${pct(etHits, results.length)}  target >= ${ERROR_TARGET * 100}%`);
  // Report-only: a model run is not a build gate.
}

main().catch((err: unknown) => {
  console.error('eval failed:', err instanceof Error ? err.message : String(err));
});
