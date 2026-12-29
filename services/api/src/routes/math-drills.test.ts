import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DrillLesson, DrillProgress, DrillRound, DrillRoundResult, WrongRecord } from '@syq/shared';
import { openInMemory, type DB } from '../db/connection.js';
import { buildServer } from '../server.js';

const STUDENT_ID = 'stu-drill';

let app: FastifyInstance;
let db: DB;

beforeEach(async () => {
  db = openInMemory();
  db.prepare('INSERT INTO students (id, name, age, grade, term) VALUES (?, ?, ?, ?, ?)').run(
    STUDENT_ID,
    '测试',
    8,
    2,
    'first',
  );
  app = await buildServer({ db });
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

const url = (path: string) => `/api/math/drill${path}`;

async function start(levelId = 'L1-1', mode: 'level' | 'review' = 'level'): Promise<DrillRound> {
  const res = await app.inject({
    method: 'POST',
    url: url('/rounds'),
    payload: { studentId: STUDENT_ID, levelId, mode },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as DrillRound;
}

interface Play {
  wrong?: number[];
  hinted?: number[];
  durationMs?: number;
}

const answersFor = (round: DrillRound, { wrong = [], hinted = [], durationMs = 3000 }: Play = {}) =>
  round.questions.map((q, i) => ({
    questionId: q.id,
    given: wrong.includes(i) ? q.answer + 1 : q.answer,
    durationMs,
    hintUsed: hinted.includes(i),
  }));

const send = (round: DrillRound, answers: unknown) =>
  app.inject({ method: 'POST', url: url(`/rounds/${round.id}/submit`), payload: { answers } });

async function play(levelId: string, options: Play = {}): Promise<DrillRoundResult> {
  const round = await start(levelId);
  const res = await send(round, answersFor(round, options));
  expect(res.statusCode).toBe(200);
  return res.json() as DrillRoundResult;
}

const progress = async () =>
  (await app.inject({ method: 'GET', url: url(`/progress?studentId=${STUDENT_ID}`) })).json() as DrillProgress;

const wrongRecords = async () =>
  (
    await app.inject({ method: 'GET', url: `/api/wrong-records?studentId=${STUDENT_ID}&source=practice&subject=math` })
  ).json() as WrongRecord[];

const count = (table: string): number =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

const makeReviewsDue = () =>
  db.prepare(`UPDATE math_drill_reviews SET next_review_at = '2000-01-01T00:00:00.000Z'`).run();

describe('rounds', () => {
  it('deals 10 questions and serves lessons', async () => {
    expect((await start()).questions).toHaveLength(10);
    const lesson = (await app.inject({ method: 'GET', url: url('/levels/L4-2/lesson') })).json() as DrillLesson;
    expect([lesson.example.prompt, lesson.practice.prompt]).toEqual(['26×4=□', '27×4=□']);
  });

  it('judges on the server and counts a resubmission once', async () => {
    const round = await start();
    const first = await send(round, answersFor(round, { wrong: [0], hinted: [1] }));
    expect(first.json()).toMatchObject({ correct: 9, hinted: 1, total: 10, stars: 1, durationMs: 30000 });

    const again = await send(round, answersFor(round));
    expect(again.json()).toEqual(first.json());
    expect(count('math_drill_answers')).toBe(10);
    expect(await wrongRecords()).toHaveLength(1);
  });

  it('rejects answers that do not fit the round', async () => {
    const round = await start();
    const answers = answersFor(round);
    expect((await send(round, answers.slice(1))).statusCode).toBe(400);
    expect((await send(round, [answers[0], ...answers.slice(0, 9)])).statusCode).toBe(400);
    // A retry question is only asked after a miss.
    const retry = { ...answers[2]!, questionId: round.questions[0]!.similar.id };
    expect((await send(round, answers.map((a, i) => (i === 2 ? retry : a)))).statusCode).toBe(400);
    expect(count('math_drill_answers')).toBe(0);
  });

  it('accepts a retry question in place of a later one after a miss', async () => {
    const round = await start();
    const first = round.questions[0]!;
    const answers = answersFor(round, { wrong: [0] });
    answers[2] = { questionId: first.similar.id, given: first.similar.answer, durationMs: 1000, hintUsed: false };
    expect((await send(round, answers)).json()).toMatchObject({ correct: 9 });
  });
});

describe('wrong records and reviews', () => {
  const missFirst = async () => {
    const round = await start();
    await send(round, answersFor(round, { wrong: [0] }));
    return round.questions[0]!;
  };

  const answerDueFact = async (factKey: string, isRight: boolean) => {
    makeReviewsDue();
    const round = await start('L1-1', 'review');
    const index = round.questions.findIndex((q) => q.factKey === factKey);
    expect(index).toBeGreaterThanOrEqual(0);
    await send(round, answersFor(round, isRight ? {} : { wrong: [index] }));
  };

  it('keeps one record per open fact and counts repeats', async () => {
    const missed = await missFirst();
    await answerDueFact(missed.factKey, false);
    const records = await wrongRecords();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ questionType: 'drill', missCount: 2, source: 'practice' });
    expect(records[0]!.title.startsWith('速算：')).toBe(true);
  });

  it('brings a due fact back into the next round', async () => {
    const missed = await missFirst();
    makeReviewsDue();
    const next = await start('L1-2');
    expect(next.questions.map((q) => q.factKey)).toContain(missed.factKey);
  });

  it('resolves a fact after four correct due reviews, and not before they are due', async () => {
    const { factKey } = await missFirst();
    await play('L1-1');
    expect(db.prepare('SELECT stage FROM math_drill_reviews').get()).toEqual({ stage: 0 });

    for (let i = 0; i < 3; i++) await answerDueFact(factKey, true);
    expect(await wrongRecords()).toHaveLength(1);
    await answerDueFact(factKey, true);
    expect(await wrongRecords()).toHaveLength(0);
    expect(count('math_drill_reviews')).toBe(0);
  });

  it('refuses a review round with nothing to review', async () => {
    const res = await app.inject({
      method: 'POST',
      url: url('/rounds'),
      payload: { studentId: STUDENT_ID, mode: 'review' },
    });
    expect(res.statusCode).toBe(409);
  });
});

describe('progress', () => {
  const unlocked = async () => (await progress()).levels.filter((l) => l.isUnlocked).map((l) => l.id);

  it('does not unlock at 17 of 20', async () => {
    expect(await progress()).toMatchObject({ correctToUnlock: 10 });
    expect((await play('L1-1', { wrong: [0] })).correctToUnlock).toBe(9);
    expect((await play('L1-1', { wrong: [0, 1] })).correctToUnlock).toBe(10);
    expect(await unlocked()).toEqual(['L1-1']);
    expect(await progress()).toMatchObject({ correctToUnlock: 10 });
  });

  // The round being submitted has no submitted_at yet and must still count as the latest one.
  it('pairs the round being submitted with the one just before it', async () => {
    await play('L1-1', { wrong: [0, 1, 2, 3] });
    await play('L1-1', { wrong: [0] });
    expect(await play('L1-1', { wrong: [0] })).toMatchObject({ unlockedLevelId: 'L1-2' });
  });

  it('unlocks on one perfect round', async () => {
    const result = await play('L1-1');
    expect(result).toMatchObject({ unlockedLevelId: 'L1-2', nextLevelId: 'L1-2' });
    expect(result).not.toHaveProperty('correctToUnlock');
    expect(await unlocked()).toEqual(['L1-1', 'L1-2']);
    expect(await progress()).toMatchObject({ recommendedLevelId: 'L1-2', correctToUnlock: 10 });
  });

  it('does not unlock when all are right but one needed a hint', async () => {
    const result = await play('L1-1', { hinted: [0] });
    expect(result).toMatchObject({ correct: 10, hinted: 1, correctToUnlock: 9 });
    expect(await unlocked()).toEqual(['L1-1']);
  });

  it('unlocks at 18 of 20 however slow', async () => {
    await play('L1-1', { wrong: [0], durationMs: 600_000 });
    const result = await play('L1-1', { wrong: [0], durationMs: 600_000 });
    expect(result).toMatchObject({ unlockedLevelId: 'L1-2', nextLevelId: 'L1-2' });
    expect(result).not.toHaveProperty('correctToUnlock');
    expect(await unlocked()).toEqual(['L1-1', 'L1-2']);
    expect(await progress()).toMatchObject({ recommendedLevelId: 'L1-2', totalStars: 4 });
  });

  it('gives no unlock hint after a review round, which does not count', async () => {
    await play('L1-1', { wrong: [0] });
    const round = await start('L1-1', 'review');
    const res = await send(round, answersFor(round));
    expect((res.json() as DrillRoundResult).correctToUnlock).toBeUndefined();
  });

  it('does not count answers that needed a hint', async () => {
    await play('L1-1', { hinted: [0, 1] });
    await play('L1-1', { hinted: [0] });
    expect(await unlocked()).toEqual(['L1-1']);
  });

  it('does not count a level opened early, even once it is reached', async () => {
    expect(await play('L1-2')).not.toHaveProperty('correctToUnlock');
    await play('L1-2');
    await play('L1-1');
    expect(await unlocked()).toEqual(['L1-1', 'L1-2']);
  });

  it('has nothing left to unlock from the last level', async () => {
    for (const { id } of (await progress()).levels.slice(0, -1)) await play(id);
    const last = (await progress()).levels.at(-1)!;
    expect(await progress()).toMatchObject({ recommendedLevelId: last.id });
    expect(await progress()).not.toHaveProperty('correctToUnlock');
    expect(await play(last.id, { wrong: [0] })).not.toHaveProperty('correctToUnlock');
  });

  it('mentions speed only after 30 steady answers', async () => {
    expect((await play('L1-1')).speed).toBeUndefined();
    expect((await play('L1-1')).speed).toBeUndefined();
    expect((await play('L1-2', { durationMs: 2000 })).speed).toEqual({
      roundMedianMs: 2000,
      previousMedianMs: 3000,
    });
  });
});

describe('reset', () => {
  const reset = (studentId = STUDENT_ID) =>
    app.inject({ method: 'POST', url: url('/reset'), payload: { studentId } });

  it('goes back to the first level with no stars, and keeps every row', async () => {
    await play('L1-1');
    await play('L1-2', { wrong: [0] });
    const res = await reset();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(await progress());

    const after = await progress();
    expect(after).toMatchObject({ recommendedLevelId: 'L1-1', correctToUnlock: 10, totalStars: 0 });
    expect(after.levels.filter((l) => l.isUnlocked).map((l) => l.id)).toEqual(['L1-1']);
    expect(after.levels.filter((l) => l.isPassed || l.bestStars > 0 || l.roundsPlayed > 0)).toEqual([]);
    expect(count('math_drill_rounds')).toBe(2);
    expect(count('math_drill_answers')).toBe(20);
  });

  it('counts rounds played afterwards, also after a second reset', async () => {
    await play('L1-1');
    await reset();
    expect(await play('L1-1')).toMatchObject({ unlockedLevelId: 'L1-2' });
    expect(await progress()).toMatchObject({ recommendedLevelId: 'L1-2', totalStars: 3 });

    expect((await reset()).statusCode).toBe(200);
    expect(await progress()).toMatchObject({ recommendedLevelId: 'L1-1', totalStars: 0 });
  });

  it('ignores a round dealt before the reset and submitted after it', async () => {
    const stale = await start();
    await reset();
    const res = await send(stale, answersFor(stale));
    expect(res.statusCode).toBe(200);
    expect(res.json()).not.toHaveProperty('unlockedLevelId');
    expect(await progress()).toMatchObject({ recommendedLevelId: 'L1-1', totalStars: 0 });
  });

  it('keeps wrong records and the review queue', async () => {
    const round = await start('L2-1');
    await send(round, answersFor(round, { wrong: [0] }));
    await reset();
    expect(await wrongRecords()).toHaveLength(1);
    expect(await progress()).toMatchObject({ reviewCount: 1 });

    makeReviewsDue();
    const next = await start();
    expect(next.questions.map((q) => q.factKey)).toContain(round.questions[0]!.factKey);
  });

  it('does not reuse weak facts from before the reset', async () => {
    const round = await start('L2-1');
    await send(round, answersFor(round, { wrong: [0, 1] }));
    // Without the review queue, only answer history could bring these back.
    db.prepare('DELETE FROM math_drill_reviews').run();
    await reset();
    const levels = (await start()).questions.map((q) => q.levelId);
    expect(new Set(levels)).toEqual(new Set(['L1-1']));
  });

  it('compares speed only with answers given since the reset', async () => {
    await play('L1-1');
    await play('L1-1');
    await play('L1-1');
    await reset();
    expect((await play('L1-1')).speed).toBeUndefined();
  });

  it('leaves other students alone', async () => {
    db.prepare('INSERT INTO students (id, name, age, grade, term) VALUES (?, ?, ?, ?, ?)').run(
      'stu-other',
      '别人',
      8,
      2,
      'first',
    );
    await play('L1-1');
    expect((await reset('stu-other')).statusCode).toBe(200);
    expect(await progress()).toMatchObject({ recommendedLevelId: 'L1-2', totalStars: 3 });
  });

  it('refuses an unknown student', async () => {
    expect((await reset('nobody')).statusCode).toBe(404);
  });
});
