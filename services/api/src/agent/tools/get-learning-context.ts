import { z } from 'zod';
import { candidateKnowledgePoints } from '../candidates.js';
import type { AgentTool } from '../types.js';

interface MasteryRow {
  mastery_score: number;
  confidence: number;
  evidence_count: number;
}
interface EvidenceRow {
  prompt: string;
  is_correct: number;
  source: string;
  diagnosed_by: string;
  created_at: string;
}

const RECENT_EVIDENCE = 3;

const Args = z.object({});

export const getLearningContext: AgentTool<z.infer<typeof Args>> = {
  name: 'get_learning_context',
  description:
    '获取这道错题的详情、候选知识点列表，以及每个候选知识点已有的作答证据和掌握度（由程序计算）。诊断前先调用一次。',
  parameters: Args,
  run(ctx) {
    const { db, wrongRecord: w, student, session } = ctx;
    const candidates = candidateKnowledgePoints(db, w.subject, student.grade).map((kp) => {
      const mastery = db
        .prepare(
          'SELECT mastery_score, confidence, evidence_count FROM mastery_records WHERE student_id = ? AND knowledge_point_id = ?',
        )
        .get(session.studentId, kp.id) as MasteryRow | undefined;
      const evidence = db
        .prepare(
          `SELECT prompt, is_correct, source, diagnosed_by, created_at FROM assessment_records
           WHERE student_id = ? AND knowledge_point_id = ?
           ORDER BY created_at DESC, id DESC LIMIT ?`,
        )
        .all(session.studentId, kp.id, RECENT_EVIDENCE) as EvidenceRow[];
      return {
        id: kp.id,
        name: kp.name,
        description: kp.description,
        mastery: mastery
          ? {
              score: mastery.mastery_score,
              confidence: mastery.confidence,
              evidenceCount: mastery.evidence_count,
            }
          : null,
        recentEvidence: evidence.map((e) => ({
          prompt: e.prompt,
          isCorrect: e.is_correct === 1,
          source: e.source,
          diagnosedBy: e.diagnosed_by,
          at: e.created_at,
        })),
      };
    });

    return {
      type: 'ok',
      content: JSON.stringify({
        grade: student.grade,
        term: student.term,
        wrongRecord: {
          subject: w.subject,
          questionType: w.questionType,
          prompt: w.prompt,
          givenAnswer: w.givenAnswer,
          expectedAnswer: w.expectedAnswer,
          missCount: w.missCount,
          source: w.source,
          // The photo itself rides on the first user message, not in this result.
          hasImage: w.imageId !== null,
        },
        candidateKnowledgePoints: candidates,
      }),
    };
  },
};
