import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  DRILL_ROUND_SIZE,
  type DrillAnswer,
  type DrillLesson,
  type DrillProgress,
  type DrillQuestion,
  type DrillRound,
  type DrillRoundResult,
} from '@syq/shared';
import type { DB } from '../db/connection.js';
import {
  answerHistory,
  finishRound,
  insertRound,
  loadRound,
  pendingReviews,
  playedRounds,
  recordAnswer,
  resetProgress,
  type DrillRoundRow,
} from '../db/math-drills.js';
import { composeRound, type LevelledFact } from '../math/drill/compose-round.js';
import { buildQuestion } from '../math/drill/generators.js';
import { DRILL_LEVELS, findLevel } from '../math/drill/levels.js';
import {
  correctNeededToPass,
  isAccuracySteady,
  isPassed,
  median,
  recommendedLevelId,
  starsFor,
  unlockedLevelIds,
  weakFactKeys,
  type PlayedRound,
} from '../math/drill/progress.js';

const DUE_PER_ROUND = 2;
const WEAK_PER_ROUND = 2;

const CreateBody = z.object({
  studentId: z.string().min(1),
  mode: z.enum(['level', 'review']).default('level'),
  levelId: z.string().optional(),
});
const SubmitBody = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string(),
        given: z.number().int().min(0).max(999_999).nullable(),
        durationMs: z.number().int().min(0).max(3_600_000),
        hintUsed: z.boolean(),
      }),
    )
    .length(DRILL_ROUND_SIZE),
});
const ProgressQuery = z.object({ studentId: z.string().min(1) });
const ResetBody = z.object({ studentId: z.string().min(1) });

/** Empty for the last level: there is nothing after it, and it is recommended even once passed. */
function unlockTarget(rounds: readonly PlayedRound[]): { correctToUnlock?: number } {
  const levelId = recommendedLevelId(DRILL_LEVELS, rounds);
  if (levelId === DRILL_LEVELS.at(-1)!.id) return {};
  return { correctToUnlock: correctNeededToPass(levelId, rounds) };
}

function progressOf(db: DB, studentId: string): DrillProgress {
  const rounds = playedRounds(db, studentId);
  const unlocked = unlockedLevelIds(DRILL_LEVELS, rounds);
  return {
    levels: DRILL_LEVELS.map(({ id, tier, tierName, name, isExtension }) => {
      const mine = rounds.filter((r) => r.levelId === id);
      return {
        id,
        tier,
        tierName,
        name,
        isExtension,
        isUnlocked: unlocked.has(id),
        isPassed: unlocked.has(id) && isPassed(id, rounds),
        bestStars: mine.length === 0 ? 0 : starsFor(Math.max(...mine.map((r) => r.independent))),
        roundsPlayed: mine.length,
      };
    }),
    recommendedLevelId: recommendedLevelId(DRILL_LEVELS, rounds),
    ...unlockTarget(rounds),
    totalStars: rounds.reduce((sum, r) => sum + starsFor(r.independent), 0),
    reviewCount: pendingReviews(db, studentId, new Date()).length,
  };
}

/** Pairs each answer with its question; null if the set could not come from one play-through. */
function matchAnswers(
  round: DrillRoundRow,
  answers: readonly DrillAnswer[],
): Array<[DrillQuestion, DrillAnswer]> | null {
  const byId = new Map<string, DrillQuestion>();
  for (const { similar, ...question } of round.questions) {
    byId.set(question.id, question);
    byId.set(similar.id, similar);
  }
  const given = new Map(answers.map((a) => [a.questionId, a.given]));
  if (given.size !== answers.length) return null;

  const retries = round.questions.filter((q) => given.has(q.similar.id)).length;
  const missed = round.questions.filter((q) => given.has(q.id) && given.get(q.id) !== q.answer).length;
  if (retries > missed) return null;

  const pairs: Array<[DrillQuestion, DrillAnswer]> = [];
  for (const answer of answers) {
    const question = byId.get(answer.questionId);
    if (!question) return null;
    pairs.push([question, answer]);
  }
  return pairs;
}

function submitRound(db: DB, round: DrillRoundRow, pairs: Array<[DrillQuestion, DrillAnswer]>): DrillRoundResult {
  const { studentId } = round;
  const before = unlockedLevelIds(DRILL_LEVELS, playedRounds(db, studentId));
  const history = answerHistory(db, studentId);
  const now = new Date();
  pairs.forEach(([question, answer], seq) => recordAnswer(db, round, seq, question, answer, now));

  const rounds = playedRounds(db, studentId);
  const unlocked = unlockedLevelIds(DRILL_LEVELS, rounds);
  const opened = DRILL_LEVELS.find((l) => unlocked.has(l.id) && !before.has(l.id));

  const nextLevelId = opened?.id ?? recommendedLevelId(DRILL_LEVELS, rounds);

  const correct = pairs.filter(([q, a]) => a.given === q.answer);
  const independent = correct.filter(([, a]) => !a.hintUsed).length;
  const durations = pairs.map(([, a]) => a.durationMs);
  const previous = history.filter((h) => h.independent).map((h) => h.durationMs);

  const result: DrillRoundResult = {
    correct: correct.length,
    hinted: correct.length - independent,
    total: pairs.length,
    durationMs: durations.reduce((sum, ms) => sum + ms, 0),
    stars: starsFor(independent),
    wrong: pairs.filter(([q, a]) => a.given !== q.answer).map(([q]) => q),
    ...(opened ? { unlockedLevelId: opened.id } : {}),
    nextLevelId,
    ...(!opened && round.countsForUnlock && round.levelId === nextLevelId ? unlockTarget(rounds) : {}),
    ...(previous.length > 0 && isAccuracySteady(answerHistory(db, studentId))
      ? { speed: { roundMedianMs: median(durations), previousMedianMs: median(previous) } }
      : {}),
  };
  finishRound(db, round.id, result);
  return result;
}

export async function registerMathDrillRoutes(app: FastifyInstance): Promise<void> {
  const db = app.db;

  app.get('/progress', async (req, reply): Promise<DrillProgress> => {
    const query = ProgressQuery.safeParse(req.query);
    if (!query.success) return reply.badRequest('missing studentId');
    return progressOf(db, query.data.studentId);
  });

  app.post('/reset', async (req, reply): Promise<DrillProgress> => {
    const body = ResetBody.safeParse(req.body);
    if (!body.success) return reply.badRequest('missing studentId');
    const { studentId } = body.data;
    if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(studentId)) {
      return reply.notFound('student not found');
    }
    resetProgress(db, studentId);
    return progressOf(db, studentId);
  });

  app.get<{ Params: { id: string } }>('/levels/:id/lesson', async (req, reply): Promise<DrillLesson> => {
    const level = findLevel(req.params.id);
    if (!level) return reply.notFound('没有这个关卡');
    const { text, example, practice } = level.lesson;
    return {
      levelId: level.id,
      levelName: level.name,
      text,
      example: buildQuestion(example, level.id, 'example', () => 0),
      practice: buildQuestion(practice, level.id, 'practice', () => 0),
    };
  });

  app.post('/rounds', async (req, reply) => {
    const body = CreateBody.safeParse(req.body);
    if (!body.success) return reply.badRequest('invalid round request');
    const { studentId, mode } = body.data;
    if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(studentId)) {
      return reply.notFound('student not found');
    }
    const rounds = playedRounds(db, studentId);
    const levelId = body.data.levelId ?? recommendedLevelId(DRILL_LEVELS, rounds);
    const level = findLevel(levelId);
    if (!level) return reply.notFound('没有这个关卡');

    const reviews = pendingReviews(db, studentId, new Date());
    let due: LevelledFact[];
    let weak: LevelledFact[] = [];
    if (mode === 'review') {
      if (reviews.length === 0) return reply.conflict('现在没有要复习的题，太棒了！');
      due = reviews.slice(0, DRILL_ROUND_SIZE);
    } else {
      due = reviews.filter((r) => r.isDue).slice(0, DUE_PER_ROUND);
      const history = answerHistory(db, studentId);
      const dueKeys = new Set(due.map((d) => d.factKey));
      weak = weakFactKeys(history)
        .filter((key) => !dueKeys.has(key))
        .slice(0, WEAK_PER_ROUND)
        .map((key) => history.find((h) => h.factKey === key)!);
    }

    const toFact = ({ skill, factKey, form, levelId: from }: LevelledFact): LevelledFact => ({
      skill,
      factKey,
      form,
      levelId: from,
    });
    const questions = composeRound({ level, due: due.map(toFact), weak: weak.map(toFact) }, Math.random);
    const id = insertRound(db, {
      studentId,
      levelId,
      mode,
      // A level a parent opens early is practice only.
      countsForUnlock: mode === 'level' && unlockedLevelIds(DRILL_LEVELS, rounds).has(levelId),
      questions,
    });
    return reply
      .code(201)
      .send({ id, levelId, levelName: level.name, mode, questions } satisfies DrillRound);
  });

  app.post<{ Params: { id: string } }>('/rounds/:id/submit', async (req, reply) => {
    const body = SubmitBody.safeParse(req.body);
    if (!body.success) return reply.badRequest('invalid answers');
    const round = loadRound(db, req.params.id);
    if (!round) return reply.notFound('找不到这一轮练习');
    if (round.result) return round.result;
    const pairs = matchAnswers(round, body.data.answers);
    if (!pairs) return reply.badRequest('答案和这一轮的题目对不上');
    return db.transaction(() => submitRound(db, round, pairs))();
  });
}
