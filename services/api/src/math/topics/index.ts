import { ageTopic } from './age.js';
import { assumeTopic } from './assume.js';
import { cleverCalcTopic } from './clever-calc.js';
import { countingTopic } from './counting.js';
import { intervalTopic } from './interval.js';
import { patternTopic } from './pattern.js';
import { periodTopic } from './period.js';
import { diffTimesTopic, sumDiffTopic, sumTimesTopic } from './quantity-relations.js';
import { substitutionTopic } from './substitution.js';
import type { TopicTemplate } from './types.js';

export type { GeneratedQuestion, TopicTemplate } from './types.js';

/** Template fallbacks for when the LLM cannot deliver, keyed by knowledge point id. */
export const TOPIC_TEMPLATES: ReadonlyMap<string, TopicTemplate> = new Map([
  ['math.g2.thinking.pattern', patternTopic(2)],
  ['math.g2.thinking.counting', countingTopic(2)],
  ['math.g2.thinking.interval', intervalTopic(2)],
  ['math.g2.thinking.clever-calc', cleverCalcTopic()],
  ['math.g2.thinking.age', ageTopic()],
  ['math.g3.thinking.pattern', patternTopic(3)],
  ['math.g3.thinking.counting', countingTopic(3)],
  ['math.g3.thinking.interval', intervalTopic(3)],
  ['math.g3.thinking.sum-diff', sumDiffTopic()],
  ['math.g3.thinking.sum-times', sumTimesTopic()],
  ['math.g3.thinking.diff-times', diffTimesTopic()],
  ['math.g3.thinking.assume', assumeTopic()],
  ['math.g3.thinking.substitution', substitutionTopic()],
  ['math.g3.thinking.period', periodTopic()],
]);

/** Offered topics that have no template fallback. */
export const TEMPLATELESS_TOPIC_IDS: ReadonlySet<string> = new Set([
  'math.g2.thinking.logic',
  'math.g3.thinking.logic',
]);
