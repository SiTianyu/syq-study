import { z } from 'zod';
import type { AgentTool } from '../types.js';

const Args = z.object({
  summary: z
    .string()
    .min(10)
    .max(500)
    .describe('给家长看的 2-3 句话：结论 + 建议。不要出现孩子的名字，不要给出掌握度数字。'),
});

export const finish: AgentTool<z.infer<typeof Args>> = {
  name: 'finish',
  description: '结束诊断并保存给家长的总结。必须先调用 record_diagnosis。',
  parameters: Args,
  run(ctx, args) {
    const row = ctx.db
      .prepare('SELECT knowledge_point_id FROM diagnosis_sessions WHERE id = ?')
      .get(ctx.session.id) as { knowledge_point_id: string | null };
    if (!row.knowledge_point_id) {
      return { type: 'error', content: '还没有记录诊断结论，请先调用 record_diagnosis（证据不足时 errorType 用 unknown）。' };
    }
    ctx.db
      .prepare(
        `UPDATE diagnosis_sessions
         SET status = 'completed', parent_summary = ?, completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`,
      )
      .run(args.summary, ctx.session.id);
    return { type: 'done', content: '诊断已完成。' };
  },
};
