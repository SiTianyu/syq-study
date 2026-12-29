import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  MATH_QUESTIONS_PER_LEVEL,
  MATH_WORKSHEET_ITEM_COUNT,
  type CreateMathWorksheetResult,
  type MathDifficulty,
  type MathGrade,
  type MathTemplateFallback,
  type MathTopic,
  type MathWorksheet,
  type MathWorksheetItem,
  type MathWorksheetSummary,
  type ReplaceMathItemResult,
} from '@syq/shared';
import { getKnowledgePoint } from '../agent/candidates.js';
import { appendAssessment } from '../db/assessments.js';
import type { DB } from '../db/connection.js';
import { recordMathThinkingMiss } from '../db/math-wrong-records.js';
import {
  insertWorksheet,
  listBankItems,
  listWorksheets,
  loadWorksheet,
  type DraftItem,
} from '../db/math-worksheets.js';
import { formatLlmClientError } from '../llm/errors.js';
import { getProvider, type LlmProvider } from '../llm/index.js';
import { TEMPLATELESS_TOPIC_IDS, TOPIC_TEMPLATES, type GeneratedQuestion } from '../math/topics/index.js';
import { freshTemplateQuestion, isMalformedReply, writeQuestions, type QuestionSlot } from '../math/worksheet-items.js';
import { renderWorksheetHtml } from '../math/worksheet-html.js';

export interface MathWorksheetRouteOptions {
  /** Test seam; defaults to the env-selected provider, resolved per request. */
  provider?: Pick<LlmProvider, 'generateThinkingQuestions'>;
}

const GRADE_LABEL: Record<MathGrade, string> = { 2: '二', 3: '三' };
const RETRY_HINT = '「推理」没有模板可替代，可以先选其他题型。';
// One spare: replace has no follow-up call, and the first may be a repeat or fail verification.
const REPLACE_CANDIDATES = 2;
const LEVELS: readonly MathDifficulty[] = [1, 2, 3];

const Grade = z.union([z.literal(2), z.literal(3)]);
const TopicsQuery = z.object({ grade: z.coerce.number().pipe(Grade) });
const ListQuery = z.object({ studentId: z.string().min(1) });
const PrintQuery = z.object({ part: z.enum(['questions', 'answers']).default('questions') });
const CreateBody = z.object({
  studentId: z.string().min(1),
  grade: Grade,
  topicIds: z.array(z.string()).min(1).max(MATH_WORKSHEET_ITEM_COUNT),
});
const MarksBody = z.object({
  marks: z
    .array(
      z.object({
        itemId: z.string().min(1),
        outcome: z.enum(['correct', 'hinted', 'wrong', 'cannot']),
        givenAnswer: z.string().max(200).optional(),
      }),
    )
    .min(1),
});
type Mark = z.infer<typeof MarksBody>['marks'][number];

function listTopics(db: DB, grade: MathGrade): MathTopic[] {
  const rows = db
    .prepare(
      `SELECT id, name, description FROM knowledge_points
       WHERE subject = 'math' AND grade = ? ORDER BY sort_index, id`,
    )
    .all(grade) as Array<{ id: string; name: string; description: string }>;
  return rows
    .filter((r) => TOPIC_TEMPLATES.has(r.id) || TEMPLATELESS_TOPIC_IDS.has(r.id))
    .map((r) => ({ ...r, grade }));
}

/**
 * Deals the level slots (1,1,2,2,3,3) to the topics round-robin, then groups them
 * by topic in request order, ascending level within a topic.
 */
function planWorksheet(topicIds: readonly string[]) {
  const slots = LEVELS.flatMap((level) => Array<MathDifficulty>(MATH_QUESTIONS_PER_LEVEL).fill(level));
  return topicIds.flatMap((topicId, t) => {
    const mine = slots.filter((_, slot) => slot % topicIds.length === t);
    return LEVELS.flatMap((difficulty) => {
      const count = mine.filter((level) => level === difficulty).length;
      return count > 0 ? [{ topicId, difficulty, count }] : [];
    });
  });
}

/** Persist one parent verdict: the item row, the evidence, and the wrong record for a miss. */
function applyMark(db: DB, studentId: string, item: MathWorksheetItem, mark: Mark): void {
  const missed = mark.outcome === 'wrong' || mark.outcome === 'cannot';
  const givenAnswer =
    mark.outcome === 'cannot' ? '不会' : mark.outcome === 'wrong' ? (mark.givenAnswer ?? '') : item.expectedAnswer;
  const wrongRecordId = missed
    ? recordMathThinkingMiss(db, {
        studentId,
        prompt: item.prompt,
        givenAnswer,
        expectedAnswer: item.expectedAnswer,
      })
    : null;

  db.prepare(
    `UPDATE math_worksheet_items
     SET outcome = ?, marked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), wrong_record_id = ? WHERE id = ?`,
  ).run(mark.outcome, wrongRecordId, item.id);

  appendAssessment(db, {
    studentId,
    // The topic the question was generated for, not a guess from its type.
    knowledgePointId: item.knowledgePointId,
    subject: 'math',
    source: 'practice',
    wrongRecordId,
    questionType: 'thinking',
    prompt: item.prompt,
    givenAnswer,
    expectedAnswer: item.expectedAnswer,
    isCorrect: !missed,
    independent: mark.outcome !== 'hinted',
    hintCount: mark.outcome === 'hinted' ? 1 : 0,
    difficulty: item.difficulty,
    evidence: mark.outcome === 'cannot' ? '不会做' : '',
    diagnosedBy: 'rule',
  });
}

export async function registerMathWorksheetRoutes(
  app: FastifyInstance,
  opts: MathWorksheetRouteOptions = {},
): Promise<void> {
  const db = app.db;

  const provider = () => opts.provider ?? getProvider();

  const questionSlot = (topicId: string, difficulty: MathDifficulty, count: number): QuestionSlot => {
    const { name, description } = getKnowledgePoint(db, topicId)!;
    return { topicId, difficulty, count, topic: { name, description } };
  };

  const fallbackReason = (error: unknown): string => {
    if (!error) return 'AI 出的题数量不够或没通过程序检查';
    app.log.error({ err: error }, 'thinking-questions failed');
    return isMalformedReply(error) ? 'AI 返回的内容格式不对' : formatLlmClientError(error, '题目生成');
  };

  const llmFailure = (reply: FastifyReply, err: unknown, hint: string) => {
    app.log.error({ err }, 'thinking-questions failed');
    const base = formatLlmClientError(err, '题目生成');
    const status = base.includes('LLM 未配置') ? 503 : 502;
    return reply.code(status).send({
      statusCode: status,
      error: status === 503 ? 'Service Unavailable' : 'Bad Gateway',
      message: hint ? `${base}。${hint}` : base,
    });
  };

  /** The sheet and item for an edit, or null after replying 404/409. */
  const editableItem = (
    reply: FastifyReply,
    worksheetId: string,
    itemId: string,
  ): { sheet: MathWorksheet; item: MathWorksheetItem } | null => {
    const sheet = loadWorksheet(db, worksheetId);
    const item = sheet?.items.find((i) => i.id === itemId);
    if (!sheet || !item) {
      reply.notFound('找不到这道题');
      return null;
    }
    if (item.outcome) {
      reply.conflict('这道题已经批改过了，不能再修改');
      return null;
    }
    return { sheet, item };
  };

  app.get('/topics', async (req, reply): Promise<MathTopic[]> => {
    const query = TopicsQuery.safeParse(req.query);
    if (!query.success) return reply.badRequest('grade 只支持 2 或 3');
    return listTopics(db, query.data.grade);
  });

  app.post('/worksheets', async (req, reply) => {
    const body = CreateBody.safeParse(req.body);
    if (!body.success) return reply.badRequest(`请选择 1 到 ${MATH_WORKSHEET_ITEM_COUNT} 个题型`);
    const { studentId, grade, topicIds } = body.data;
    const available = new Set(listTopics(db, grade).map((t) => t.id));
    if (topicIds.some((id) => !available.has(id))) return reply.badRequest('包含本年级没有的题型');
    if (new Set(topicIds).size !== topicIds.length) return reply.badRequest('题型重复');
    if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(studentId)) {
      return reply.notFound('student not found');
    }

    // Everything, LLM calls included, happens before the first write.
    const slots = planWorksheet(topicIds).map((s) => questionSlot(s.topicId, s.difficulty, s.count));
    const { bySlot, error } = await writeQuestions(provider, grade, slots);

    const items: DraftItem[] = [];
    const taken = bySlot.flat().map((q) => q.prompt);
    let fallbackCount = 0;
    slots.forEach(({ topicId, difficulty, count }, index) => {
      const written = bySlot[index]!;
      items.push(
        ...written.map((q): DraftItem => ({ ...q, knowledgePointId: topicId, origin: 'llm', difficulty })),
      );
      const template = TOPIC_TEMPLATES.get(topicId);
      if (!template) return;
      for (let n = written.length; n < count; n++) {
        const question = freshTemplateQuestion(template, Math.random, difficulty, taken);
        if (!question) break;
        taken.push(question.prompt);
        items.push({ ...question, knowledgePointId: topicId, origin: 'template', difficulty });
        fallbackCount++;
      }
    });
    if (items.length === 0) {
      return llmFailure(reply, error ?? new Error('没有生成可用的题目'), RETRY_HINT);
    }
    const templateFallback: MathTemplateFallback | undefined =
      fallbackCount > 0 ? { count: fallbackCount, reason: fallbackReason(error) } : undefined;

    const id = insertWorksheet(db, { studentId, grade, title: `${GRADE_LABEL[grade]}年级数学思维练习` }, items);
    return reply
      .code(201)
      .send({
        worksheet: loadWorksheet(db, id)!,
        requestedCount: MATH_WORKSHEET_ITEM_COUNT,
        ...(templateFallback ? { templateFallback } : {}),
      } satisfies CreateMathWorksheetResult);
  });

  app.get('/items', async (req, reply): Promise<MathWorksheetItem[]> => {
    const query = ListQuery.safeParse(req.query);
    if (!query.success) return reply.badRequest('missing studentId');
    return listBankItems(db, query.data.studentId);
  });

  app.get('/worksheets', async (req, reply): Promise<MathWorksheetSummary[]> => {
    const query = ListQuery.safeParse(req.query);
    if (!query.success) return reply.badRequest('missing studentId');
    return listWorksheets(db, query.data.studentId);
  });

  app.get<{ Params: { id: string } }>('/worksheets/:id', async (req, reply): Promise<MathWorksheet> => {
    return loadWorksheet(db, req.params.id) ?? reply.notFound('worksheet not found');
  });

  app.delete<{ Params: { id: string } }>('/worksheets/:id', async (req, reply) => {
    const sheet = loadWorksheet(db, req.params.id);
    if (!sheet) return reply.notFound('worksheet not found');
    if (sheet.markedCount > 0) return reply.conflict('已经批改过的练习卷不能删除');
    db.prepare('DELETE FROM math_worksheets WHERE id = ?').run(sheet.id);
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string; itemId: string } }>(
    '/worksheets/:id/items/:itemId/replace',
    async (req, reply) => {
      const { id, itemId } = req.params;
      const found = editableItem(reply, id, itemId);
      if (!found) return reply;
      const { sheet, item } = found;
      const taken = sheet.items.map((i) => i.prompt);

      const { bySlot, error } = await writeQuestions(
        provider,
        sheet.grade,
        [questionSlot(item.knowledgePointId, item.difficulty, REPLACE_CANDIDATES)],
        { taken, maxCalls: 1, avoid: item.prompt },
      );
      // The item may have been marked or removed while the model was writing.
      if (!editableItem(reply, id, itemId)) return reply;

      let question: GeneratedQuestion | undefined = bySlot[0]![0];
      const origin = question ? 'llm' : 'template';
      let templateFallback: MathTemplateFallback | undefined;
      if (!question) {
        const template = TOPIC_TEMPLATES.get(item.knowledgePointId);
        if (!template) return llmFailure(reply, error ?? new Error('没有生成可用的题目'), '');
        const fallback = freshTemplateQuestion(template, Math.random, item.difficulty, taken);
        if (!fallback) return reply.conflict('这个题型暂时出不了不重复的新题');
        question = fallback;
        templateFallback = { count: 1, reason: fallbackReason(error) };
      }

      db.prepare(
        `UPDATE math_worksheet_items
         SET prompt = ?, expected_answer = ?, solution = ?, origin = ?, needs_review = ? WHERE id = ?`,
      ).run(question.prompt, question.expectedAnswer, question.solution, origin, origin === 'llm' ? 1 : 0, item.id);
      return {
        ...loadWorksheet(db, id)!,
        ...(templateFallback ? { templateFallback } : {}),
      } satisfies ReplaceMathItemResult;
    },
  );

  app.post<{ Params: { id: string; itemId: string } }>(
    '/worksheets/:id/items/:itemId/approve',
    async (req, reply) => {
      const found = editableItem(reply, req.params.id, req.params.itemId);
      if (!found) return reply;
      db.prepare('UPDATE math_worksheet_items SET needs_review = 0 WHERE id = ?').run(found.item.id);
      return loadWorksheet(db, found.sheet.id)!;
    },
  );

  app.delete<{ Params: { id: string; itemId: string } }>(
    '/worksheets/:id/items/:itemId',
    async (req, reply) => {
      const found = editableItem(reply, req.params.id, req.params.itemId);
      if (!found) return reply;
      const { sheet, item } = found;
      db.transaction(() => {
        db.prepare('DELETE FROM math_worksheet_items WHERE id = ?').run(item.id);
        // Once anything is marked the sheet is on paper, and numbers must keep matching it.
        if (sheet.markedCount === 0) {
          db.prepare('UPDATE math_worksheet_items SET seq = seq - 1 WHERE worksheet_id = ? AND seq > ?').run(
            sheet.id,
            item.seq,
          );
        }
      })();
      return loadWorksheet(db, sheet.id)!;
    },
  );

  app.get<{ Params: { id: string } }>('/worksheets/:id/print', async (req, reply) => {
    const query = PrintQuery.safeParse(req.query);
    if (!query.success) return reply.badRequest('part 只支持 questions 或 answers');
    const sheet = loadWorksheet(db, req.params.id);
    if (!sheet) return reply.notFound('worksheet not found');
    if (sheet.items.some((i) => i.needsReview)) return reply.conflict('还有题目没有审核，审核后才能打印');
    return reply.type('text/html; charset=utf-8').send(renderWorksheetHtml(sheet, query.data.part));
  });

  app.post<{ Params: { id: string } }>('/worksheets/:id/marks', async (req, reply) => {
    const body = MarksBody.safeParse(req.body);
    if (!body.success) return reply.badRequest('invalid marks');
    const sheet = loadWorksheet(db, req.params.id);
    if (!sheet) return reply.notFound('worksheet not found');
    const { marks } = body.data;
    if (new Set(marks.map((m) => m.itemId)).size !== marks.length) return reply.badRequest('同一道题出现了两次');

    // Validate every mark before writing any, so a bad one leaves nothing behind.
    const byId = new Map(sheet.items.map((i) => [i.id, i]));
    const pairs: Array<[MathWorksheetItem, Mark]> = [];
    for (const mark of marks) {
      const item = byId.get(mark.itemId);
      if (!item) return reply.notFound('这道题不在这张练习卷里');
      if (item.outcome) return reply.conflict(`第 ${item.seq} 题已经批改过了`);
      // Unreviewed means never printed, so the child cannot have answered it.
      if (item.needsReview) return reply.conflict(`第 ${item.seq} 题还没有审核，不能批改`);
      pairs.push([item, mark]);
    }
    db.transaction(() => {
      for (const [item, mark] of pairs) applyMark(db, sheet.studentId, item, mark);
    })();
    return loadWorksheet(db, sheet.id)!;
  });
}
