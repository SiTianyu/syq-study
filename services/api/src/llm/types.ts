import { z } from 'zod';
import type { Bbox, Char, Exercise, HomeworkQuestionType, Term, WrongRecord } from '@syq/shared';

export const ExtractedCharSchema = z.object({
  char: z.string().min(1).max(4),
  pinyin: z.string().min(1),
  words: z.array(z.string().min(1)).default([]),
});

export const ExtractedWordListSchema = z.object({
  entries: z.array(ExtractedCharSchema).min(1),
});

export type ExtractedWordList = z.infer<typeof ExtractedWordListSchema>;

export const BboxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});

export const GradedHomeworkItemSchema = z.object({
  questionType: z.string().min(1),
  prompt: z.string().min(1),
  studentAnswer: z.string(),
  expectedAnswer: z.string(),
  isCorrect: z.boolean(),
  relatedChar: z.string().max(4).optional(),
  bbox: BboxSchema.optional(),
});

export const GradedHomeworkSchema = z.object({
  items: z.array(GradedHomeworkItemSchema).min(1),
});

export type GradedHomework = z.infer<typeof GradedHomeworkSchema>;
export type GradedHomeworkItem = z.infer<typeof GradedHomeworkItemSchema>;

export interface GradeHomeworkInput {
  image: Buffer;
  mimeType: string;
  grade: number;
  term: Term;
  subject: 'chinese';
}

export interface ExtractFromImageInput {
  image: Buffer;
  mimeType: string;
  grade: number;
  term: Term;
  schema: 'word-list' | 'exercise-from-photo';
}

/** Phase 4 contract — defined early so the provider interface is stable. */
export interface GenerateSimilarInput {
  wrongRecord: WrongRecord;
  char: Char;
  examples: Exercise[];
}

export type { Bbox, HomeworkQuestionType };
