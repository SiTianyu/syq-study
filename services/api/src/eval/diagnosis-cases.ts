import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const ERROR_TYPES = [
  'concept',
  'method',
  'reasoning',
  'calculation',
  'reading',
  'transfer',
  'unknown',
] as const;

export const DiagnosisCase = z.object({
  id: z.string().min(1),
  subject: z.enum(['chinese', 'math']),
  grade: z.number().int().min(1).max(2),
  term: z.enum(['first', 'second']),
  questionType: z.string().min(1),
  prompt: z.string().min(1),
  expectedAnswer: z.string().min(1),
  givenAnswer: z.string(),
  expectedKnowledgePointId: z.string().min(1),
  expectedErrorType: z.enum(ERROR_TYPES),
});
export type DiagnosisCase = z.infer<typeof DiagnosisCase>;

const FILE = resolve(dirname(fileURLToPath(import.meta.url)), 'diagnosis-cases.json');

export function loadCases(): DiagnosisCase[] {
  return z.array(DiagnosisCase).parse(JSON.parse(readFileSync(FILE, 'utf8')));
}
