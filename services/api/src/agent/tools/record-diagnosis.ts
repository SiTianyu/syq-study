import { z } from 'zod';
import type { ErrorType } from '@syq/shared';
import { appendAssessment } from '../../db/assessments.js';
import { candidateKnowledgePoints } from '../candidates.js';
import type { AgentTool } from '../types.js';

export const ERROR_TYPES = [
  'concept',
  'method',
  'reasoning',
  'calculation',
  'reading',
  'transfer',
  'unknown',
] as const satisfies readonly ErrorType[];

// errorType is a plain string here (not z.enum) so a bad value reaches run()
// and comes back as a readable message instead of a generic zod error.
const Args = z.object({
  knowledgePointId: z.string().min(1).describe('必须来自候选知识点列表的 id'),
  errorType: z
    .string()
    .describe(
      'concept 概念不清 | method 方法不会 | reasoning 推理/审题 | calculation 计算失误 | reading 看错/读错 | transfer 迁移不会 | unknown 证据不足',
    ),
  confidence: z.number().min(0).max(1).describe('你对这个结论的把握，0-1；只有一次错误时应偏低'),
  evidence: z.string().min(1).describe('支持结论的依据，一两句话'),
});

export const recordDiagnosis: AgentTool<z.infer<typeof Args>> = {
  name: 'record_diagnosis',
  description:
    '记录诊断结论（知识点 + 错误类型 + 把握）。只能记录一次。掌握度由程序根据证据重新计算，不需要你提供。',
  parameters: Args,
  run(ctx, args) {
    const { db, wrongRecord: w, student, session } = ctx;

    const candidates = candidateKnowledgePoints(db, w.subject, student.grade);
    if (!candidates.some((c) => c.id === args.knowledgePointId)) {
      return {
        type: 'error',
        content: `knowledgePointId "${args.knowledgePointId}" 不在候选列表中。可选：${candidates.map((c) => c.id).join(', ')}`,
      };
    }
    const errorType = ERROR_TYPES.find((t) => t === args.errorType);
    if (!errorType) {
      return {
        type: 'error',
        content: `errorType "${args.errorType}" 无效。可选：${ERROR_TYPES.join(', ')}`,
      };
    }
    const recorded = db
      .prepare('SELECT knowledge_point_id FROM diagnosis_sessions WHERE id = ?')
      .get(session.id) as { knowledge_point_id: string | null };
    if (recorded.knowledge_point_id) {
      return { type: 'error', content: '诊断结论已经记录过，不能重复记录。请继续下一步或 finish。' };
    }

    const probed = db
      .prepare('SELECT COUNT(*) AS n FROM diagnosis_probes WHERE session_id = ? AND outcome IS NOT NULL')
      .get(session.id) as { n: number };

    db.transaction(() => {
      db.prepare(
        'UPDATE diagnosis_sessions SET knowledge_point_id = ?, error_type = ?, confidence = ? WHERE id = ?',
      ).run(args.knowledgePointId, errorType, args.confidence, session.id);
      appendAssessment(db, {
        studentId: session.studentId,
        knowledgePointId: args.knowledgePointId,
        subject: w.subject,
        source: probed.n > 0 ? 'probe' : w.source,
        wrongRecordId: w.id,
        questionType: w.questionType,
        prompt: w.prompt,
        givenAnswer: w.givenAnswer,
        expectedAnswer: w.expectedAnswer,
        isCorrect: false,
        errorType,
        evidence: args.evidence,
        diagnosedBy: 'llm',
      });
    })();
    return { type: 'ok', content: '诊断已记录。' };
  },
};
