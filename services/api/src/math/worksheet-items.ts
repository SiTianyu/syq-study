import type { MathDifficulty, MathGrade } from '@syq/shared';
import { ZodError } from 'zod';
import type { LlmProvider } from '../llm/index.js';
import type { ThinkingQuestion } from '../llm/types.js';
import { checkArithmetic, verifyEquation } from './arithmetic.js';
import { CHILD_NAMES, type Rng } from './topics/random.js';
import type { GeneratedQuestion, TopicTemplate } from './topics/index.js';

const NAMES = new RegExp(CHILD_NAMES.join('|'), 'g');

/** Two prompts differing only in the children's names are the same maths question. */
function mathIdentity(prompt: string): string {
  return prompt.replace(NAMES, '○').replace(/\s+/g, '');
}

/**
 * A question not already on the sheet. Falls back to "same maths, different
 * names" for narrow topics, and null when even that is exhausted.
 */
export function freshTemplateQuestion(
  template: TopicTemplate,
  rng: Rng,
  difficulty: MathDifficulty,
  taken: readonly string[],
): GeneratedQuestion | null {
  const identities = new Set(taken.map(mathIdentity));
  for (let i = 0; i < 100; i++) {
    const q = template.generate(rng, difficulty);
    if (!identities.has(mathIdentity(q.prompt))) return q;
  }
  for (let i = 0; i < 200; i++) {
    const q = template.generate(rng, difficulty);
    if (!taken.includes(q.prompt)) return q;
  }
  return null;
}

export interface QuestionSlot {
  topicId: string;
  topic: { name: string; description: string };
  difficulty: MathDifficulty;
  count: number;
}

const MAX_NUMBER: Record<MathGrade, number> = { 2: 100, 3: 200 };
// "第300个是什么" and "400米的路每隔5米栽一棵" are normal at this level.
const LARGE_NUMBER_TOPIC = /\.(period|interval)$/;
const LARGE_MAX_NUMBER = 1000;

function maxNumber(topicId: string, grade: MathGrade): number {
  return LARGE_NUMBER_TOPIC.test(topicId) ? LARGE_MAX_NUMBER : MAX_NUMBER[grade];
}

/**
 * verifyEquation only reads a single number. For "大数50，小数30" the equation has
 * to produce one of the numbers in the answer.
 */
function contradictsAnswer(equation: string, answer: string): boolean {
  const verdict = verifyEquation(equation, answer);
  if (verdict !== 'unknown') return verdict === 'mismatch';
  const value = checkArithmetic(equation)?.expected;
  const numbers = answer.match(/\d+/g)?.map(Number);
  return typeof value === 'number' && numbers !== undefined && !numbers.includes(value);
}

function rejection(q: ThinkingQuestion, limit: number, seen: ReadonlySet<string>): string | null {
  const excerpt = `「${q.prompt.slice(0, 15)}…」`;
  if (seen.has(mathIdentity(q.prompt))) return `${excerpt}与已有题目重复`;
  if ((q.prompt.match(/\d+/g) ?? []).some((n) => Number(n) > limit)) return `${excerpt}数字超过${limit}`;
  if (q.equation && contradictsAnswer(q.equation, q.expectedAnswer)) return `${excerpt}算式结果和答案不一致`;
  return null;
}

/** The model answered, but not with anything readable, so asking again can help. */
export function isMalformedReply(err: unknown): boolean {
  return err instanceof SyntaxError || err instanceof ZodError;
}

export interface WrittenQuestions {
  /** Usable questions per slot, in slot order. */
  bySlot: GeneratedQuestion[][];
  /** The last LLM error, if any call threw. */
  error: unknown;
}

/**
 * All slots in one LLM call, then at most `maxCalls - 1` follow-ups for what is still
 * missing. A call that failed in transport is not followed up: it already had its retry.
 */
export async function writeQuestions(
  provider: () => Pick<LlmProvider, 'generateThinkingQuestions'>,
  grade: MathGrade,
  slots: readonly QuestionSlot[],
  options: { taken?: readonly string[]; maxCalls?: number; avoid?: string } = {},
): Promise<WrittenQuestions> {
  const { taken = [], maxCalls = 2, avoid } = options;
  const bySlot: GeneratedQuestion[][] = slots.map(() => []);
  const rejected: string[][] = slots.map(() => []);
  const seen = new Set(taken.map(mathIdentity));
  let error: unknown = null;

  for (let call = 0; call < maxCalls; call++) {
    const open = slots.flatMap((slot, index) => {
      const count = slot.count - bySlot[index]!.length;
      return count > 0 ? [{ slot, index, count }] : [];
    });
    if (open.length === 0) break;

    let questions: ThinkingQuestion[];
    try {
      ({ questions } = await provider().generateThinkingQuestions({
        grade,
        requests: open.map(({ slot, index, count }) => ({
          topic: slot.topic,
          difficulty: slot.difficulty,
          count,
          maxNumber: maxNumber(slot.topicId, grade),
          ...(rejected[index]!.length > 0 ? { rejected: rejected[index]! } : {}),
          ...(avoid ? { avoid } : {}),
        })),
      }));
    } catch (err) {
      error = err;
      if (!isMalformedReply(err)) break;
      for (const { index } of open) rejected[index] = ['返回内容不是要求的 JSON 格式'];
      continue;
    }

    for (const q of questions) {
      const target = open.length === 1 ? open[0] : open[q.request - 1];
      if (!target) continue;
      const accepted = bySlot[target.index]!;
      if (accepted.length >= target.slot.count) continue;
      const reason = rejection(q, maxNumber(target.slot.topicId, grade), seen);
      if (reason) {
        rejected[target.index]!.push(reason);
        continue;
      }
      seen.add(mathIdentity(q.prompt));
      accepted.push({
        prompt: q.prompt,
        expectedAnswer: q.expectedAnswer,
        solution: q.solution,
        ...(q.equation ? { equation: q.equation } : {}),
      });
    }
  }
  return { bySlot, error };
}
