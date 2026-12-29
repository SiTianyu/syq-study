import type { DrillForm, DrillQuestion, DrillSkill } from '@syq/shared';

/** Enough to regenerate a question about one fact. */
export interface FactSpec {
  skill: DrillSkill;
  factKey: string;
  form: DrillForm;
}

export type Random = () => number;

export type QuestionBody = Pick<DrillQuestion, 'prompt' | 'answer' | 'steps' | 'hint'>;

export const productKey = (a: number, b: number): string => `${Math.min(a, b)}x${Math.max(a, b)}`;

export const quotientKey = (dividend: number, divisor: number): string => `${dividend}/${divisor}`;

export function operands(factKey: string): [number, number] {
  const [a, b] = factKey.split(/[x/]/).map(Number);
  return [a!, b!];
}

/** A random source that always returns 0 keeps the key's order. */
export const maybeSwap = (a: number, b: number, random: Random): [number, number] =>
  random() < 0.5 ? [a, b] : [b, a];
