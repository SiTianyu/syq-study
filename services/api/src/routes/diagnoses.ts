import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type {
  CreateDiagnosisResponse,
  DiagnosisDetail,
  DiagnosisParentCorrection,
  DiagnosisProbe,
  DiagnosisSession,
  DiagnosisStatus,
  DiagnosisTrajectoryStep,
  ErrorType,
  KnowledgePoint,
  ProbeOutcome,
  Subject,
  VariantExercise,
  VariantOutcome,
} from '@syq/shared';
import { candidatesForWrongRecord, getKnowledgePoint } from '../agent/candidates.js';
import { runDiagnosis } from '../agent/loop.js';
import {
  appendStep,
  listSteps,
  type AssistantPayload,
  type ParentInputPayload,
  type ToolPayload,
} from '../agent/steps.js';
import { ERROR_TYPES } from '../agent/tools/record-diagnosis.js';
import type { AgentProvider } from '../agent/types.js';
import { appendAssessment } from '../db/assessments.js';
import type { DB } from '../db/connection.js';
import { toDiagnosableRecord, type WrongRow } from '../db/wrong-records.js';
import { getProvider } from '../llm/index.js';
import { mapToKnowledgePoint } from '../questions/knowledge-point-mapping.js';

export interface DiagnosisRouteOptions {
  /** Test seam; defaults to the env-selected provider, resolved per run. */
  provider?: AgentProvider;
}

interface SessionRow {
  id: string;
  student_id: string;
  wrong_record_id: string;
  status: DiagnosisStatus;
  knowledge_point_id: string | null;
  error_type: ErrorType | null;
  confidence: number | null;
  parent_summary: string | null;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}
interface ProbeRow {
  id: string;
  session_id: string;
  question: string;
  purpose: string;
  outcome: ProbeOutcome | null;
  parent_note: string | null;
  answered_at: string | null;
}
interface VariantRow {
  id: string;
  session_id: string;
  wrong_record_id: string;
  question_type: string;
  prompt: string;
  expected_answer: string;
  difficulty: 1 | 2 | 3;
  outcome: VariantOutcome | null;
  answered_at: string | null;
}

const CreateBody = z.object({ wrongRecordId: z.string().min(1) });
const ProbeBody = z.object({
  probeId: z.string().min(1),
  outcome: z.enum(['got_it', 'partial', 'no']),
  parentNote: z.string().max(500).optional(),
});
const CorrectionBody = z.object({
  knowledgePointId: z.string().min(1).optional(),
  errorType: z.enum(ERROR_TYPES).optional(),
});
const VariantBody = z.object({ outcome: z.enum(['correct', 'wrong']) });

const toSession = (r: SessionRow): DiagnosisSession => ({
  id: r.id,
  studentId: r.student_id,
  wrongRecordId: r.wrong_record_id,
  status: r.status,
  knowledgePointId: r.knowledge_point_id,
  errorType: r.error_type,
  confidence: r.confidence,
  parentSummary: r.parent_summary,
  errorMessage: r.error_message,
  createdAt: r.created_at,
  completedAt: r.completed_at,
});

const toProbe = (r: ProbeRow): DiagnosisProbe => ({
  id: r.id,
  sessionId: r.session_id,
  question: r.question,
  purpose: r.purpose,
  outcome: r.outcome,
  parentNote: r.parent_note,
  answeredAt: r.answered_at,
});

const toVariant = (r: VariantRow): VariantExercise => ({
  id: r.id,
  sessionId: r.session_id,
  wrongRecordId: r.wrong_record_id,
  questionType: r.question_type,
  prompt: r.prompt,
  expectedAnswer: r.expected_answer,
  difficulty: r.difficulty,
  outcome: r.outcome,
  answeredAt: r.answered_at,
});

const clip = (s: string, n = 160): string => (s.length > n ? `${s.slice(0, n)}…` : s);

function trajectory(db: DB, sessionId: string): DiagnosisTrajectoryStep[] {
  return listSteps(db, sessionId).map((s) => {
    const base = { seq: s.seq, role: s.role, toolName: s.tool_name, createdAt: s.created_at };
    const payload = JSON.parse(s.payload) as unknown;
    if (s.role === 'assistant') {
      const p = payload as AssistantPayload;
      const call = p.toolCalls[0];
      return { ...base, summary: call ? `调用 ${call.name}` : clip(p.content ?? '') };
    }
    if (s.role === 'tool') return { ...base, summary: clip((payload as ToolPayload).content) };
    if (s.role === 'parent_input') {
      return { ...base, summary: `家长回答了 ${(payload as ParentInputPayload).answers.length} 个问题` };
    }
    return { ...base, summary: '提示继续' };
  });
}

function parentCorrection(db: DB, session: SessionRow): DiagnosisParentCorrection | null {
  const row = db
    .prepare(
      `SELECT knowledge_point_id, error_type, created_at FROM assessment_records
       WHERE wrong_record_id = ? AND diagnosed_by = 'parent'
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(session.wrong_record_id) as
    | { knowledge_point_id: string; error_type: ErrorType | null; created_at: string }
    | undefined;
  return row
    ? { knowledgePointId: row.knowledge_point_id, errorType: row.error_type, createdAt: row.created_at }
    : null;
}

function loadDetail(db: DB, session: SessionRow): DiagnosisDetail {
  const subject = db
    .prepare('SELECT subject FROM wrong_records WHERE id = ?')
    .get(session.wrong_record_id) as { subject: DiagnosisDetail['subject'] };
  const probes = db
    .prepare('SELECT * FROM diagnosis_probes WHERE session_id = ? ORDER BY rowid')
    .all(session.id) as ProbeRow[];
  const variants = db
    .prepare('SELECT * FROM variant_exercises WHERE session_id = ? ORDER BY rowid')
    .all(session.id) as VariantRow[];
  return {
    session: toSession(session),
    subject: subject.subject,
    probes: probes.map(toProbe),
    variants: variants.map(toVariant),
    trajectory: trajectory(db, session.id),
    parentCorrection: parentCorrection(db, session),
  };
}

export async function registerDiagnosisRoutes(
  app: FastifyInstance,
  opts: DiagnosisRouteOptions = {},
): Promise<void> {
  const db = app.db;
  // Guards against two loops appending to one session (e.g. a double-tapped answer).
  const active = new Set<string>();

  // A restart kills any in-process loop; its session would otherwise sit in 'running' forever.
  db.prepare(
    `UPDATE diagnosis_sessions
     SET status = 'failed', error_message = '服务重启，诊断被中断，请重新发起',
         completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE status = 'running'`,
  ).run();

  const start = (sessionId: string): void => {
    if (active.has(sessionId)) return;
    active.add(sessionId);
    // Not awaited: the request has already been answered with 202.
    void runDiagnosis({ db, provider: opts.provider ?? getProvider(), log: app.log }, sessionId).finally(() =>
      active.delete(sessionId),
    );
  };

  const findSession = (id: string): SessionRow | undefined =>
    db.prepare('SELECT * FROM diagnosis_sessions WHERE id = ?').get(id) as SessionRow | undefined;

  app.post('/', async (req, reply) => {
    const body = CreateBody.safeParse(req.body);
    if (!body.success) return reply.badRequest('missing wrongRecordId');
    const wrong = db.prepare('SELECT * FROM wrong_records WHERE id = ?').get(body.data.wrongRecordId) as
      | WrongRow
      | undefined;
    if (!wrong) return reply.notFound('wrong record not found');
    if (toDiagnosableRecord(wrong) === null) return reply.badRequest('该学科暂不支持诊断');

    const inFlight = db
      .prepare(
        "SELECT id FROM diagnosis_sessions WHERE wrong_record_id = ? AND status IN ('running', 'awaiting_parent')",
      )
      .get(wrong.id) as { id: string } | undefined;
    if (inFlight) {
      return reply
        .code(409)
        .send({ statusCode: 409, error: 'Conflict', message: '这道错题正在诊断中', sessionId: inFlight.id });
    }

    const sessionId = nanoid(12);
    db.prepare(
      "INSERT INTO diagnosis_sessions (id, student_id, wrong_record_id, status) VALUES (?, ?, ?, 'running')",
    ).run(sessionId, wrong.student_id, wrong.id);
    start(sessionId);
    return reply.code(202).send({ sessionId } satisfies CreateDiagnosisResponse);
  });

  app.get('/:id', async (req, reply): Promise<DiagnosisDetail> => {
    const session = findSession((req.params as { id: string }).id);
    if (!session) return reply.notFound('diagnosis not found');
    return loadDetail(db, session);
  });

  // Feeds the parent-correction picker; same list PATCH validates against.
  app.get('/:id/candidates', async (req, reply): Promise<KnowledgePoint[]> => {
    const session = findSession((req.params as { id: string }).id);
    if (!session) return reply.notFound('diagnosis not found');
    const wrong = db.prepare('SELECT id, subject FROM wrong_records WHERE id = ?').get(session.wrong_record_id) as {
      id: string;
      subject: Subject;
    };
    const student = db.prepare('SELECT grade FROM students WHERE id = ?').get(session.student_id) as {
      grade: number;
    };
    return candidatesForWrongRecord(db, wrong, student.grade);
  });

  app.post('/:id/probes', async (req, reply) => {
    const session = findSession((req.params as { id: string }).id);
    if (!session) return reply.notFound('diagnosis not found');
    const body = ProbeBody.safeParse(req.body);
    if (!body.success) return reply.badRequest('invalid probe answer');
    if (session.status !== 'awaiting_parent') return reply.conflict('诊断当前不在等待家长回答');

    const probe = db
      .prepare('SELECT * FROM diagnosis_probes WHERE id = ? AND session_id = ?')
      .get(body.data.probeId, session.id) as ProbeRow | undefined;
    if (!probe) return reply.notFound('probe not found');
    if (probe.outcome) return reply.conflict('这个问题已经回答过了');

    let resumed = false;
    db.transaction(() => {
      db.prepare(
        `UPDATE diagnosis_probes
         SET outcome = ?, parent_note = ?, answered_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
      ).run(body.data.outcome, body.data.parentNote ?? null, probe.id);

      const pending = db
        .prepare('SELECT COUNT(*) AS n FROM diagnosis_probes WHERE session_id = ? AND outcome IS NULL')
        .get(session.id) as { n: number };
      if (pending.n > 0) return;

      // One parent_input step per batch: it is the tool result of the ask_parent call
      // that suspended the loop, and tool results must follow their call one-to-one.
      const steps = listSteps(db, session.id);
      const reported = new Set(
        steps
          .filter((s) => s.role === 'parent_input')
          .flatMap((s) => (JSON.parse(s.payload) as ParentInputPayload).answers.map((a) => a.probeId)),
      );
      const lastAssistant = [...steps].reverse().find((s) => s.role === 'assistant');
      const toolCallId = (JSON.parse(lastAssistant?.payload ?? '{"toolCalls":[]}') as AssistantPayload)
        .toolCalls[0]?.id;
      const answered = (
        db.prepare('SELECT * FROM diagnosis_probes WHERE session_id = ? AND outcome IS NOT NULL ORDER BY rowid').all(
          session.id,
        ) as ProbeRow[]
      ).filter((p) => !reported.has(p.id));

      appendStep(db, session.id, 'parent_input', {
        toolCallId: toolCallId ?? '',
        answers: answered.map((p) => ({
          probeId: p.id,
          question: p.question,
          outcome: p.outcome ?? '',
          parentNote: p.parent_note,
        })),
      } satisfies ParentInputPayload);
      db.prepare("UPDATE diagnosis_sessions SET status = 'running' WHERE id = ?").run(session.id);
      resumed = true;
    })();

    if (resumed) start(session.id);
    return { status: resumed ? 'running' : 'awaiting_parent' };
  });

  // Parent correction: appended as new evidence; the agent's own row stays.
  app.patch('/:id', async (req, reply): Promise<DiagnosisDetail> => {
    const session = findSession((req.params as { id: string }).id);
    if (!session) return reply.notFound('diagnosis not found');
    const body = CorrectionBody.safeParse(req.body);
    if (!body.success) return reply.badRequest('invalid correction');
    const { knowledgePointId, errorType } = body.data;
    if (knowledgePointId === undefined && errorType === undefined) {
      return reply.badRequest('nothing to correct');
    }

    const wrong = toDiagnosableRecord(
      db.prepare('SELECT * FROM wrong_records WHERE id = ?').get(session.wrong_record_id) as WrongRow,
    );
    if (!wrong) return reply.badRequest('该学科暂不支持诊断');
    const student = db.prepare('SELECT grade, term FROM students WHERE id = ?').get(session.student_id) as {
      grade: number;
      term: 'first' | 'second';
    };

    if (knowledgePointId !== undefined) {
      const ok = candidatesForWrongRecord(db, wrong, student.grade).some(
        (c) => c.id === knowledgePointId,
      );
      if (!ok) return reply.badRequest('knowledgePointId is not a candidate for this question');
    }
    const kpId =
      knowledgePointId ??
      session.knowledge_point_id ??
      mapToKnowledgePoint({
        subject: wrong.subject,
        questionType: wrong.questionType,
        grade: student.grade,
        term: student.term,
        prompt: wrong.prompt,
      });
    if (!getKnowledgePoint(db, kpId)) return reply.badRequest('unknown knowledge point');

    appendAssessment(db, {
      studentId: session.student_id,
      knowledgePointId: kpId,
      subject: wrong.subject,
      source: wrong.source,
      wrongRecordId: wrong.id,
      questionType: wrong.questionType,
      prompt: wrong.prompt,
      givenAnswer: wrong.givenAnswer,
      expectedAnswer: wrong.expectedAnswer,
      isCorrect: false,
      errorType: errorType ?? session.error_type,
      evidence: '家长订正',
      diagnosedBy: 'parent',
    });
    return loadDetail(db, session);
  });

  app.post('/:id/variants/:vid', async (req, reply) => {
    const { id, vid } = req.params as { id: string; vid: string };
    const session = findSession(id);
    if (!session) return reply.notFound('diagnosis not found');
    const body = VariantBody.safeParse(req.body);
    if (!body.success) return reply.badRequest('invalid outcome');
    const variant = db
      .prepare('SELECT * FROM variant_exercises WHERE id = ? AND session_id = ?')
      .get(vid, id) as VariantRow | undefined;
    if (!variant) return reply.notFound('variant not found');
    if (variant.outcome) return reply.conflict('这道变式题已经记录过了');

    const wrong = toDiagnosableRecord(
      db.prepare('SELECT * FROM wrong_records WHERE id = ?').get(session.wrong_record_id) as WrongRow,
    );
    if (!wrong) return reply.badRequest('该学科暂不支持诊断');
    const student = db.prepare('SELECT grade, term FROM students WHERE id = ?').get(session.student_id) as {
      grade: number;
      term: 'first' | 'second';
    };
    const kpId =
      session.knowledge_point_id ??
      mapToKnowledgePoint({
        subject: wrong.subject,
        questionType: variant.question_type,
        grade: student.grade,
        term: student.term,
        prompt: variant.prompt,
      });
    const isCorrect = body.data.outcome === 'correct';

    let resolved = false;
    db.transaction(() => {
      db.prepare(
        `UPDATE variant_exercises
         SET outcome = ?, answered_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
      ).run(body.data.outcome, variant.id);
      appendAssessment(db, {
        studentId: session.student_id,
        knowledgePointId: kpId,
        subject: wrong.subject,
        source: 'variant',
        wrongRecordId: wrong.id,
        questionType: variant.question_type,
        prompt: variant.prompt,
        givenAnswer: isCorrect ? variant.expected_answer : '',
        expectedAnswer: variant.expected_answer,
        isCorrect,
        difficulty: variant.difficulty,
        diagnosedBy: 'rule',
      });
      const open = db
        .prepare("SELECT COUNT(*) AS n FROM variant_exercises WHERE session_id = ? AND (outcome IS NULL OR outcome != 'correct')")
        .get(id) as { n: number };
      if (open.n === 0) {
        resolved =
          db
            .prepare(
              `UPDATE wrong_records SET resolved_at = datetime('now'), last_reviewed_at = datetime('now')
               WHERE id = ? AND resolved_at IS NULL`,
            )
            .run(wrong.id).changes > 0;
      }
    })();
    return { resolvedWrongRecord: resolved };
  });
}
