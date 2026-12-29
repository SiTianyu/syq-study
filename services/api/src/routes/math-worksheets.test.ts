import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type {
  CreateMathWorksheetResult,
  KnowledgePoint,
  MathTopic,
  MathWorksheet,
  ReplaceMathItemResult,
} from '@syq/shared';
import { candidatesForWrongRecord } from '../agent/candidates.js';
import { openInMemory, type DB } from '../db/connection.js';
import type { ThinkingQuestions, ThinkingQuestionsInput } from '../llm/types.js';
import { buildServer } from '../server.js';

const STUDENT_ID = 'stu-math';
const LOGIC_G3 = 'math.g3.thinking.logic';
const SUM_DIFF = 'math.g3.thinking.sum-diff';
const ASSUME = 'math.g3.thinking.assume';

type LlmQuestion = ThinkingQuestions['questions'][number];
const llmQuestion = (n: number, extra: Partial<LlmQuestion> = {}): LlmQuestion => ({
  request: 1,
  prompt: `推理题${n}`,
  expectedAnswer: String(n),
  solution: `解析${n}`,
  ...extra,
});

let app: FastifyInstance;
let db: DB;
let llmInputs: ThinkingQuestionsInput[];
let llmReply: (input: ThinkingQuestionsInput) => LlmQuestion[];

beforeEach(async () => {
  db = openInMemory();
  db.prepare('INSERT INTO students (id, name, age, grade, term) VALUES (?, ?, ?, ?, ?)').run(
    STUDENT_ID,
    '测试',
    7,
    2,
    'first',
  );
  llmInputs = [];
  let written = 0;
  llmReply = ({ requests }) =>
    requests.flatMap((r, i) =>
      Array.from({ length: r.count }, () => llmQuestion(++written, { request: i + 1 })),
    );
  app = await buildServer({
    db,
    thinkingProvider: {
      generateThinkingQuestions: async (input) => {
        llmInputs.push(input);
        return { questions: llmReply(input) };
      },
    },
  });
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

function create(topicIds: string[], grade = 3) {
  return app.inject({
    method: 'POST',
    url: '/api/math/worksheets',
    payload: { studentId: STUDENT_ID, grade, topicIds },
  });
}

async function createSheet(topicIds: string[]): Promise<MathWorksheet> {
  const res = await create(topicIds);
  expect(res.statusCode).toBe(201);
  return (res.json() as CreateMathWorksheetResult).worksheet;
}

const llmDown = () => {
  llmReply = () => {
    throw new Error('fetch failed');
  };
};

/** A sheet of template questions, which need no review. */
async function createTemplateSheet(topicIds: string[]): Promise<MathWorksheet> {
  llmDown();
  return createSheet(topicIds);
}

const post = (url: string, payload?: object) =>
  app.inject({ method: 'POST', url: `/api/math${url}`, ...(payload ? { payload } : {}) });
const get = (url: string) => app.inject({ method: 'GET', url: `/api/math${url}` });
const del = (url: string) => app.inject({ method: 'DELETE', url: `/api/math${url}` });
const count = (table: string): number =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('topics', () => {
  it('lists the topics of each grade', async () => {
    const g2 = (await get('/topics?grade=2')).json() as MathTopic[];
    expect(g2.map((t) => t.id.split('.').pop())).toEqual([
      'pattern',
      'counting',
      'interval',
      'clever-calc',
      'logic',
      'age',
    ]);
    const g3 = (await get('/topics?grade=3')).json() as MathTopic[];
    expect(g3.map((t) => t.name)).toEqual([
      '找规律',
      '数图形',
      '植树与间隔',
      '和差问题',
      '和倍问题',
      '差倍问题',
      '假设法（鸡兔同笼）',
      '等量代换',
      '周期问题',
      '推理',
    ]);
    expect((await get('/topics?grade=4')).statusCode).toBe(400);
  });
});

describe('creating a worksheet', () => {
  it('writes the whole sheet in one LLM call and flags it for review', async () => {
    const res = await create([SUM_DIFF, LOGIC_G3, ASSUME]);
    expect(res.statusCode).toBe(201);
    const { worksheet, requestedCount, templateFallback } = res.json() as CreateMathWorksheetResult;
    expect(requestedCount).toBe(6);
    expect(templateFallback).toBeUndefined();
    expect(worksheet.items.map((i) => i.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(worksheet.items.every((i) => i.needsReview && i.origin === 'llm')).toBe(true);
    expect(llmInputs).toHaveLength(1);
    expect(llmInputs[0]!.grade).toBe(3);
    expect(llmInputs[0]!.requests.map((r) => [r.topic.name, r.difficulty, r.count, r.maxNumber])).toEqual([
      ['和差问题', 1, 1, 200],
      ['和差问题', 2, 1, 200],
      ['推理', 1, 1, 200],
      ['推理', 3, 1, 200],
      ['假设法（鸡兔同笼）', 2, 1, 200],
      ['假设法（鸡兔同笼）', 3, 1, 200],
    ]);

    const list = (await get(`/worksheets?studentId=${STUDENT_ID}`)).json() as MathWorksheet[];
    expect(list).toMatchObject([{ id: worksheet.id, itemCount: 6, markedCount: 0 }]);
    expect((await get(`/worksheets/${worksheet.id}`)).json()).toEqual(worksheet);
  });

  it.each([
    ['1 topic', [SUM_DIFF], [[0, 1], [0, 1], [0, 2], [0, 2], [0, 3], [0, 3]]],
    ['2 topics', [SUM_DIFF, ASSUME], [[0, 1], [0, 2], [0, 3], [1, 1], [1, 2], [1, 3]]],
    [
      '6 topics',
      [SUM_DIFF, ASSUME, 'math.g3.thinking.pattern', 'math.g3.thinking.period', 'math.g3.thinking.counting', 'math.g3.thinking.interval'],
      [[0, 1], [1, 1], [2, 2], [3, 2], [4, 3], [5, 3]],
    ],
  ])('spreads two questions per level over %s', async (_name, topicIds, expected) => {
    const sheet = await createSheet(topicIds);
    expect(sheet.items.map((i) => [topicIds.indexOf(i.knowledgePointId), i.difficulty])).toEqual(expected);
  });

  it('asks once more for only the rejected slots, saying why', async () => {
    llmReply = () =>
      llmInputs.length === 1
        ? [
            llmQuestion(4, { request: 1, equation: '2+2=□' }),
            llmQuestion(5, { request: 2, equation: '2+2=□' }),
            llmQuestion(4, { request: 3 }),
            llmQuestion(201, { request: 4 }),
            llmQuestion(8, { request: 5 }),
            llmQuestion(9, { request: 6 }),
          ]
        : [
            llmQuestion(10, { request: 1 }),
            llmQuestion(11, { request: 2 }),
            llmQuestion(12, { request: 3 }),
          ];
    const sheet = await createSheet([LOGIC_G3, SUM_DIFF]);
    expect(llmInputs).toHaveLength(2);
    expect(llmInputs[1]!.requests.map((r) => [r.difficulty, r.count])).toEqual([[2, 1], [3, 1], [1, 1]]);
    expect(llmInputs[1]!.requests.map((r) => r.rejected)).toEqual([
      [expect.stringContaining('不一致')],
      [expect.stringContaining('重复')],
      [expect.stringContaining('超过200')],
    ]);
    expect(sheet.items.map((i) => i.prompt)).toEqual(
      [4, 10, 11, 12, 8, 9].map((n) => `推理题${n}`),
    );
  });

  it.each([
    ['one of two numbers matches', '大数50，小数30', '(80-20)÷2=□', true],
    ['neither number matches', '大数50，小数30', '80-20=□', false],
    ['the answer is a sentence', '甲有30张', '60÷2=□', true],
    ['the answer has no number', '小红', '1+1=□', true],
  ])('checks the equation when %s', async (_name, expectedAnswer, equation, accepted) => {
    llmReply = () => [llmQuestion(1, { expectedAnswer, equation })];
    const res = await create([LOGIC_G3]);
    expect(res.statusCode).toBe(accepted ? 201 : 502);
  });

  it('allows period questions larger numbers than other topics', async () => {
    llmReply = () => [llmQuestion(300)];
    const period = await createSheet(['math.g3.thinking.period']);
    expect(period.items[0]).toMatchObject({ origin: 'llm', prompt: '推理题300' });
    expect(llmInputs[0]!.requests[0]!.maxNumber).toBe(1000);
  });

  it('fills what is still missing after two calls from templates, and says so', async () => {
    llmReply = () => [llmQuestion(1)];
    const { worksheet, templateFallback } = (await create([SUM_DIFF])).json() as CreateMathWorksheetResult;
    expect(llmInputs).toHaveLength(2);
    expect(worksheet.items.map((i) => i.origin)).toEqual(['llm', 'template', 'template', 'template', 'template', 'template']);
    expect(worksheet.items.map((i) => i.needsReview)).toEqual([true, false, false, false, false, false]);
    expect(templateFallback).toEqual({ count: 5, reason: expect.stringContaining('没通过') });
  });

  it('follows up after a malformed reply', async () => {
    const good = llmReply;
    llmReply = (input) => {
      if (llmInputs.length === 1) throw new SyntaxError('Unexpected token');
      return good(input);
    };
    const sheet = await createSheet([LOGIC_G3]);
    expect(llmInputs).toHaveLength(2);
    expect(sheet.items).toHaveLength(6);
  });

  it.each([
    ['the request fails', 'fetch failed', '无法连接'],
    ['no LLM is configured', 'LLM_NOT_CONFIGURED: set ARK_API_KEY', 'LLM 未配置'],
  ])('uses templates without a second call when %s', async (_name, message, reason) => {
    llmReply = () => {
      throw new Error(message);
    };
    const res = await create([SUM_DIFF, LOGIC_G3]);
    expect(res.statusCode).toBe(201);
    const { worksheet, requestedCount, templateFallback } = res.json() as CreateMathWorksheetResult;
    expect(llmInputs).toHaveLength(1);
    expect(worksheet.items.map((i) => i.knowledgePointId)).toEqual([SUM_DIFF, SUM_DIFF, SUM_DIFF]);
    expect(requestedCount).toBe(6);
    expect(templateFallback).toEqual({ count: 3, reason: expect.stringContaining(reason) });
  });

  it('saves nothing when nothing can be produced, and says how to proceed', async () => {
    llmDown();
    const res = await create([LOGIC_G3]);
    expect(res.statusCode).toBe(502);
    expect((res.json() as { message: string }).message).toContain('没有模板可替代');
    expect(count('math_worksheets')).toBe(0);
    expect(count('math_worksheet_items')).toBe(0);
  });

  it('answers 503 when no LLM is configured and there is no template', async () => {
    llmReply = () => {
      throw new Error('LLM_NOT_CONFIGURED: set ARK_API_KEY in environment');
    };
    expect((await create([LOGIC_G3])).statusCode).toBe(503);
  });

  it.each([
    ['no topics', [], 3],
    ['more topics than questions', Array<string>(7).fill(SUM_DIFF), 3],
    ['a repeated topic', [SUM_DIFF, SUM_DIFF], 3],
    ['a topic from the other grade', [SUM_DIFF], 2],
  ])('rejects %s', async (_name, topicIds, grade) => {
    expect((await create(topicIds, grade)).statusCode).toBe(400);
    expect(count('math_worksheets')).toBe(0);
  });
});

describe('editing', () => {
  it('replaces an item in place with one LLM call', async () => {
    const sheet = await createTemplateSheet([SUM_DIFF]);
    llmInputs = [];
    llmReply = () => [llmQuestion(99)];
    const target = sheet.items[1]!;
    const res = await post(`/worksheets/${sheet.id}/items/${target.id}/replace`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).not.toHaveProperty('templateFallback');
    expect((res.json() as MathWorksheet).items[1]).toMatchObject({
      id: target.id,
      seq: 2,
      origin: 'llm',
      prompt: '推理题99',
      needsReview: true,
    });
    expect(llmInputs).toHaveLength(1);
    expect(llmInputs[0]!.requests).toMatchObject([{ count: 2, avoid: target.prompt }]);
  });

  it('replaces from the template, with a notice, when the LLM fails', async () => {
    const sheet = await createSheet([SUM_DIFF]);
    llmDown();
    const res = await post(`/worksheets/${sheet.id}/items/${sheet.items[1]!.id}/replace`);
    expect(res.statusCode).toBe(200);
    const body = res.json() as ReplaceMathItemResult;
    expect(body.templateFallback).toEqual({ count: 1, reason: expect.stringContaining('无法连接') });
    expect(body.items[1]).toMatchObject({ origin: 'template', needsReview: false });
    expect(sheet.items.map((i) => i.prompt)).not.toContain(body.items[1]!.prompt);
  });

  it('replaces an approved LLM item with one that needs review again', async () => {
    const sheet = await createSheet([LOGIC_G3]);
    const base = `/worksheets/${sheet.id}/items/${sheet.items[0]!.id}`;
    llmReply = () => [llmQuestion(99)];
    expect(((await post(`${base}/approve`)).json() as MathWorksheet).items[0]!.needsReview).toBe(false);
    const after = ((await post(`${base}/replace`)).json() as MathWorksheet).items[0]!;
    expect(after).toMatchObject({ prompt: '推理题99', expectedAnswer: '99', needsReview: true });
  });

  it('keeps the old item when the LLM cannot replace it and there is no template', async () => {
    const sheet = await createSheet([LOGIC_G3]);
    llmReply = () => [llmQuestion(1)];
    const res = await post(`/worksheets/${sheet.id}/items/${sheet.items[0]!.id}/replace`);
    expect(res.statusCode).toBe(502);
    expect((await get(`/worksheets/${sheet.id}`)).json()).toEqual(sheet);
  });

  it('renumbers after a delete only while nothing is marked', async () => {
    const sheet = await createTemplateSheet([SUM_DIFF]);
    const [first, second, third] = sheet.items;
    const url = `/worksheets/${sheet.id}`;
    const unmarked = (await del(`${url}/items/${first!.id}`)).json() as MathWorksheet;
    expect(unmarked.items.map((i) => i.seq)).toEqual([1, 2, 3, 4, 5]);

    await post(`${url}/marks`, { marks: [{ itemId: second!.id, outcome: 'correct' }] });
    const marked = (await del(`${url}/items/${third!.id}`)).json() as MathWorksheet;
    expect(marked.items.map((i) => i.seq)).toEqual([1, 3, 4, 5]);

    for (const res of [
      await del(`${url}/items/${second!.id}`),
      await post(`${url}/items/${second!.id}/replace`),
      await post(`${url}/items/${second!.id}/approve`),
      await del(url),
    ]) {
      expect(res.statusCode).toBe(409);
    }
  });

  it('deletes an unmarked worksheet', async () => {
    const sheet = await createTemplateSheet([SUM_DIFF]);
    expect((await del(`/worksheets/${sheet.id}`)).statusCode).toBe(204);
    expect(count('math_worksheet_items')).toBe(0);
  });
});

describe('question bank items', () => {
  it('lists newest worksheet first then by number, without unreviewed questions', async () => {
    const writeWithLlm = llmReply;
    const older = await createTemplateSheet([SUM_DIFF]);
    // Only 推理 (requests 1 to 3) comes from the model; 和差 falls back to templates.
    const olderCalls = llmInputs.length;
    llmReply = (input) => {
      if (llmInputs.length > olderCalls + 1) throw new Error('fetch failed');
      return writeWithLlm(input).filter((q) => q.request <= 3);
    };
    const newer = await createSheet([LOGIC_G3, SUM_DIFF]);
    const bank = async () =>
      (await get(`/items?studentId=${STUDENT_ID}`)).json() as MathWorksheet['items'];

    const reviewed = newer.items.filter((i) => !i.needsReview);
    expect(await bank()).toEqual([...reviewed, ...older.items]);

    const pending = newer.items.find((i) => i.needsReview)!;
    await post(`/worksheets/${newer.id}/items/${pending.id}/approve`);
    expect((await bank()).map((i) => i.id)).toContain(pending.id);

    expect((await get('/items?studentId=someone-else')).json()).toEqual([]);
    expect((await get('/items')).statusCode).toBe(400);
  });
});

describe('marking unreviewed items', () => {
  it('is rejected, since they were never printed', async () => {
    const sheet = await createSheet([LOGIC_G3]);
    const res = await post(`/worksheets/${sheet.id}/marks`, {
      marks: [{ itemId: sheet.items[0]!.id, outcome: 'correct' }],
    });
    expect(res.statusCode).toBe(409);
    expect(count('assessment_records')).toBe(0);
  });
});

describe('printing', () => {
  it('waits for LLM items to be approved, then escapes everything', async () => {
    llmReply = () => [llmQuestion(1, { prompt: '<script>alert("x")</script> & 比大小', expectedAnswer: '<b>', solution: "a<b 且 'c'" })];
    const sheet = await createSheet([LOGIC_G3]);
    const url = `/worksheets/${sheet.id}`;
    expect((await get(`${url}/print?part=questions`)).statusCode).toBe(409);
    await post(`${url}/items/${sheet.items[0]!.id}/approve`);

    const questions = await get(`${url}/print?part=questions`);
    expect(questions.headers['content-type']).toContain('text/html');
    expect(questions.body).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; 比大小');
    expect(questions.body).not.toContain('<script>');
    expect(questions.body).toContain('姓名');
    expect(questions.body).toContain('window.print()');
    expect(questions.body).not.toContain('a&lt;b');

    const answers = (await get(`${url}/print?part=answers`)).body;
    expect(answers).toContain('答案：&lt;b&gt;');
    expect(answers).toContain('a&lt;b 且 &#39;c&#39;');
    expect((await get(`${url}/print?part=other`)).statusCode).toBe(400);
  });
});

describe('marking', () => {
  it('writes the evidence and wrong records for all four outcomes', async () => {
    const sheet = await createTemplateSheet([SUM_DIFF]);
    const [a, b, c, d] = sheet.items;
    const res = await post(`/worksheets/${sheet.id}/marks`, {
      marks: [
        { itemId: a!.id, outcome: 'correct' },
        { itemId: b!.id, outcome: 'hinted' },
        { itemId: c!.id, outcome: 'wrong', givenAnswer: '99999' },
        { itemId: d!.id, outcome: 'cannot' },
      ],
    });
    expect(res.statusCode).toBe(200);
    const marked = res.json() as MathWorksheet;
    expect(marked.markedCount).toBe(4);
    expect(marked.items.map((i) => i.outcome)).toEqual(['correct', 'hinted', 'wrong', 'cannot', null, null]);
    expect(marked.items.map((i) => i.wrongRecordId !== null)).toEqual([false, false, true, true, false, false]);

    const records = db.prepare('SELECT * FROM wrong_records ORDER BY rowid').all();
    expect(records).toMatchObject([
      { id: marked.items[2]!.wrongRecordId, source: 'practice', subject: 'math', question_type: 'thinking', prompt: c!.prompt, given_answer: '99999', expected_answer: c!.expectedAnswer, char_id: null },
      { id: marked.items[3]!.wrongRecordId, given_answer: '不会', prompt: d!.prompt },
    ]);
    expect((records[0] as { title: string }).title).toMatch(/^思维拓展：/);

    const evidence = db.prepare('SELECT * FROM assessment_records ORDER BY rowid').all();
    const common = { source: 'practice', diagnosed_by: 'rule', knowledge_point_id: SUM_DIFF };
    expect(evidence).toMatchObject([
      { ...common, difficulty: 1, is_correct: 1, independent: 1, hint_count: 0, wrong_record_id: null },
      { ...common, difficulty: 1, is_correct: 1, independent: 0, hint_count: 1, wrong_record_id: null },
      { ...common, difficulty: 2, is_correct: 0, wrong_record_id: marked.items[2]!.wrongRecordId, given_answer: '99999' },
      { ...common, difficulty: 2, is_correct: 0, wrong_record_id: marked.items[3]!.wrongRecordId, evidence: '不会做' },
    ]);
    expect(count('mastery_records')).toBe(1);

    const book = await app.inject({ method: 'GET', url: `/api/wrong-records?studentId=${STUDENT_ID}&source=practice,homework` });
    expect(book.json()).toHaveLength(2);
  });

  it('writes nothing when any mark is a repeat or belongs elsewhere', async () => {
    const sheet = await createTemplateSheet([SUM_DIFF]);
    const other = await createTemplateSheet([ASSUME]);
    const [a, b] = sheet.items;
    const url = `/worksheets/${sheet.id}/marks`;
    await post(url, { marks: [{ itemId: a!.id, outcome: 'wrong' }] });

    const again = await post(url, { marks: [{ itemId: b!.id, outcome: 'wrong' }, { itemId: a!.id, outcome: 'correct' }] });
    expect(again.statusCode).toBe(409);
    const foreign = await post(url, { marks: [{ itemId: b!.id, outcome: 'wrong' }, { itemId: other.items[0]!.id, outcome: 'wrong' }] });
    expect(foreign.statusCode).toBe(404);
    const twice = await post(url, { marks: [{ itemId: b!.id, outcome: 'wrong' }, { itemId: b!.id, outcome: 'wrong' }] });
    expect(twice.statusCode).toBe(400);
    expect(count('wrong_records')).toBe(1);
    expect(count('assessment_records')).toBe(1);

    expect((await post(url, { marks: [{ itemId: b!.id, outcome: 'correct' }] })).statusCode).toBe(200);
  });
});

describe('diagnosis candidates', () => {
  it('follow the grade of a grade-3 question missed by a grade-2 student', async () => {
    const sheet = await createTemplateSheet([SUM_DIFF]);
    const marked = (
      await post(`/worksheets/${sheet.id}/marks`, { marks: [{ itemId: sheet.items[0]!.id, outcome: 'wrong' }] })
    ).json() as MathWorksheet;
    const id = marked.items[0]!.wrongRecordId!;

    const ids = candidatesForWrongRecord(db, { id, subject: 'math' }, 2).map((k) => k.id);
    expect(ids).toContain(SUM_DIFF);
    expect(ids.some((k) => k.startsWith('math.g2.'))).toBe(false);

    db.prepare("INSERT INTO diagnosis_sessions (id, student_id, wrong_record_id, status) VALUES ('s1', ?, ?, 'completed')").run(STUDENT_ID, id);
    const res = await app.inject({ method: 'GET', url: '/api/diagnoses/s1/candidates' });
    expect((res.json() as KnowledgePoint[]).map((k) => k.id)).toContain(SUM_DIFF);
  });

  it('fall back to the student grade without a rule assessment', () => {
    const ids = candidatesForWrongRecord(db, { id: 'none', subject: 'math' }, 2).map((k) => k.id);
    expect(ids).toContain('math.g2.thinking.age');
  });
});
