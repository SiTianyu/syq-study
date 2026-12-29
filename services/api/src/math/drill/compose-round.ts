import { DRILL_ROUND_SIZE, type DrillQuestion, type DrillRoundQuestion } from '@syq/shared';
import type { FactSpec, Random } from './fact.js';
import { buildQuestion } from './generators.js';
import type { DrillLevel } from './levels.js';

export interface LevelledFact extends FactSpec {
  levelId: string;
}

export interface RoundPlan {
  level: DrillLevel;
  /** Reviews that must appear, most overdue first. */
  due: readonly LevelledFact[];
  weak: readonly LevelledFact[];
}

const ORDER_ATTEMPTS = 8;
const MAX_PASSES = 20;

function shuffled<T>(items: readonly T[], random: Random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The same fact written another way where there is one. */
function freshWording(fact: LevelledFact, taken: ReadonlySet<string>, random: Random): DrillQuestion {
  const { levelId, ...spec } = fact;
  let question = buildQuestion(spec, levelId, '', random);
  for (let n = 1; n < ORDER_ATTEMPTS && taken.has(question.prompt); n++) {
    question = buildQuestion(spec, levelId, '', random);
  }
  return question;
}

export function composeRound({ level, due, weak }: RoundPlan, random: Random): DrillRoundQuestion[] {
  const prompts = new Set<string>();
  const facts = new Set<string>();
  const groups: DrillQuestion[][] = [];
  let size = 0;

  const add = (group: LevelledFact[], allowRepeat = false): void => {
    const built = group.map((f) => freshWording(f, prompts, random));
    if (!allowRepeat && built.some((q) => prompts.has(q.prompt))) return;
    built.forEach((q) => {
      prompts.add(q.prompt);
      facts.add(q.factKey);
    });
    groups.push(built);
    size += built.length;
  };

  for (const fact of [...due, ...weak]) {
    if (!facts.has(fact.factKey)) add([fact]);
  }

  const pool = level.pool.map((g) => g.map((s): LevelledFact => ({ ...s, levelId: level.id })));
  // An odd number of reviews leaves one slot, too few for a pair.
  const fit = (group: LevelledFact[]) => group.slice(0, DRILL_ROUND_SIZE - size);
  // New facts first; small pools then come round again with other wordings.
  for (const group of shuffled(pool, random)) {
    if (size < DRILL_ROUND_SIZE && !group.some((f) => facts.has(f.factKey))) add(fit(group));
  }
  for (let pass = 0; pass < MAX_PASSES && size < DRILL_ROUND_SIZE; pass++) {
    for (const group of shuffled(pool, random)) {
      if (size < DRILL_ROUND_SIZE) add(fit(group));
    }
  }
  // Only reachable with a random source that never varies the wording.
  while (size < DRILL_ROUND_SIZE) {
    for (const group of pool) {
      if (size < DRILL_ROUND_SIZE) add(fit(group), true);
    }
  }

  return shuffled(groups, random)
    .flat()
    .map((question, i) => {
      const id = `q${i + 1}`;
      const similar = freshWording(question, new Set([question.prompt]), random);
      return { ...question, id, similar: { ...similar, id: `${id}r` } };
    });
}
