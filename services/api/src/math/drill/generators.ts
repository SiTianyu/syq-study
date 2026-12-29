import type { DrillQuestion } from '@syq/shared';
import { divisionQuestion } from './division.js';
import type { FactSpec, QuestionBody, Random } from './fact.js';
import { roundProductQuestion } from './round-product.js';
import { splitMultiplyQuestion } from './split-multiply.js';
import { timesTableQuestion } from './times-table.js';

const GENERATORS: Record<FactSpec['skill'], (spec: FactSpec, random: Random) => QuestionBody> = {
  'times-table': timesTableQuestion,
  'table-division': divisionQuestion,
  'round-product': roundProductQuestion,
  'split-multiply': splitMultiplyQuestion,
  // L5 is not built yet.
  'special-number': () => {
    throw new Error('special-number has no generator');
  },
};

export function buildQuestion(
  spec: FactSpec,
  levelId: string,
  id: string,
  random: Random,
): DrillQuestion {
  return { id, levelId, ...spec, ...GENERATORS[spec.skill](spec, random) };
}
