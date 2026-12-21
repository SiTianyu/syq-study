import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { AgentTool } from '../types.js';

const Args = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().min(1).describe('家长可以直接朗读给孩子听的口头问题'),
        purpose: z.string().min(1).describe('这个问题要验证什么（给家长看）'),
      }),
    )
    .min(1)
    .max(2),
});

export const askParent: AgentTool<z.infer<typeof Args>> = {
  name: 'ask_parent',
  description:
    '请家长口头问孩子 1-2 个小问题并反馈结果。调用后诊断会暂停，等家长回答后再继续。只在现有证据无法区分原因时使用。',
  parameters: Args,
  run(ctx, args) {
    const unanswered = ctx.db
      .prepare('SELECT COUNT(*) AS n FROM diagnosis_probes WHERE session_id = ? AND outcome IS NULL')
      .get(ctx.session.id) as { n: number };
    if (unanswered.n > 0) {
      return { type: 'error', content: '上一轮问题家长还没回答完，请等待，不要重复提问。' };
    }
    const insert = ctx.db.prepare(
      'INSERT INTO diagnosis_probes (id, session_id, question, purpose) VALUES (?, ?, ?, ?)',
    );
    ctx.db.transaction(() => {
      for (const q of args.questions) insert.run(nanoid(12), ctx.session.id, q.question, q.purpose);
    })();
    return { type: 'suspend' };
  },
};
