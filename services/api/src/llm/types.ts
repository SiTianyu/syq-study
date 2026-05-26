import { z } from 'zod';
import type { Term } from '@syq/shared';

export const ExtractedCharSchema = z.object({
  char: z.string().min(1).max(4),
  pinyin: z.string().min(1),
  words: z.array(z.string().min(1)).default([]),
});

export const ExtractedWordListSchema = z.object({
  entries: z.array(ExtractedCharSchema).min(1),
});

export type ExtractedWordList = z.infer<typeof ExtractedWordListSchema>;

export interface ExtractFromImageInput {
  image: Buffer;
  mimeType: string;
  grade: number;
  term: Term;
  schema: 'word-list' | 'exercise-from-photo';
}

export interface GenerateSimilarInput {
  wrongAnswerId: string;
  studentId: string;
}
