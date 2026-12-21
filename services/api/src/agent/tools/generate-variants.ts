import { nanoid } from 'nanoid';
import { z } from 'zod';
import { verifyEquation } from '../../math/arithmetic.js';
import { generateSimilarCached } from '../../llm/index.js';
import { mapToKnowledgePoint } from '../../questions/knowledge-point-mapping.js';
import { getKnowledgePoint } from '../candidates.js';
import type { AgentTool } from '../types.js';
import { checkAnswer } from './check-answer.js';

const Args = z.object({
  count: z.number().int().min(1).max(3).default(2).describe('变式题数量，1-3'),
});

export const generateVariants: AgentTool<z.infer<typeof Args>> = {
  name: 'generate_variants',
  description:
    '针对已记录的知识点生成变式题，保存后由家长让孩子做，用来验证是否真正掌握。每次诊断只能调用一次，应在 record_diagnosis 之后调用。',
  parameters: Args,
  async run(ctx, args) {
    const { db, wrongRecord: w, student, session } = ctx;
    const existing = db
      .prepare('SELECT COUNT(*) AS n FROM variant_exercises WHERE session_id = ?')
      .get(session.id) as { n: number };
    if (existing.n > 0) return { type: 'error', content: '已经生成过变式题，不要重复生成。' };

    const row = db
      .prepare('SELECT knowledge_point_id FROM diagnosis_sessions WHERE id = ?')
      .get(session.id) as { knowledge_point_id: string | null };
    const kpId =
      row.knowledge_point_id ??
      mapToKnowledgePoint({
        subject: w.subject,
        questionType: w.questionType,
        grade: student.grade,
        term: student.term,
        prompt: w.prompt,
      });
    const knowledgePoint = getKnowledgePoint(db, kpId);
    if (!knowledgePoint) return { type: 'error', content: `知识点 ${kpId} 不存在。` };

    const { result } = await generateSimilarCached(
      { wrongRecord: w, knowledgePoint, count: args.count, grade: student.grade, term: student.term },
      ctx.log,
      ctx.provider,
    );

    // The model's own arithmetic is the weak spot, so solve it again here and
    // drop disagreements — both the prompt's own arithmetic and the equation a word
    // problem was set up with. Questions the program cannot parse are kept as-is.
    const kept = result.questions.filter((q) => {
      if (w.subject !== 'math') return true;
      if (checkAnswer({ subject: 'math', prompt: q.prompt, answer: q.expectedAnswer }).verdict === 'incorrect') {
        return false;
      }
      return !q.equation || verifyEquation(q.equation, q.expectedAnswer) !== 'mismatch';
    });
    if (kept.length === 0) {
      return { type: 'error', content: '生成的变式题答案未通过校验，无法使用。可以直接 finish。' };
    }

    const insert = db.prepare(
      `INSERT INTO variant_exercises (id, session_id, wrong_record_id, question_type, prompt, expected_answer, difficulty)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    db.transaction(() => {
      for (const q of kept) {
        insert.run(nanoid(12), session.id, w.id, q.questionType, q.prompt, q.expectedAnswer, q.difficulty);
      }
    })();
    return {
      type: 'ok',
      content: JSON.stringify({ saved: kept.length, droppedByVerification: result.questions.length - kept.length }),
    };
  },
};
