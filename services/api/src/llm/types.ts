import { z } from 'zod';
import type {
  Bbox,
  HomeworkQuestionType,
  KnowledgePoint,
  Subject,
  Term,
} from '@syq/shared';
import type { DiagnosableWrongRecord } from '../db/wrong-records.js';

export const ExtractedCharSchema = z.object({
  char: z.string().min(1).max(4),
  pinyin: z.string().min(1),
  words: z.array(z.string().min(1)).default([]),
});

export const ExtractedWordListSchema = z.object({
  entries: z.array(ExtractedCharSchema).min(1),
});

export type ExtractedWordList = z.infer<typeof ExtractedWordListSchema>;

// Models return null or junk for fields that do not apply; losing the whole batch over
// an optional equation would be worse than losing the equation.
const EquationSchema = z.string().optional().catch(undefined);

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
  equation: EquationSchema,
  relatedChar: z.string().max(4).optional(),
  bbox: BboxSchema.optional(),
});

export const GradedHomeworkSchema = z.object({
  items: z.array(GradedHomeworkItemSchema).min(1),
});

export type GradedHomework = z.infer<typeof GradedHomeworkSchema>;
export type GradedHomeworkItem = z.infer<typeof GradedHomeworkItemSchema>;

export const ExtractedQuestionSchema = z.object({
  questionType: z.string().min(1),
  prompt: z.string().min(1),
  expectedAnswer: z.string().default(''),
  equation: EquationSchema,
  relatedChar: z.string().max(4).optional(),
  bbox: BboxSchema.optional(),
});

export const ExtractedQuestionsSchema = z.object({
  questions: z.array(ExtractedQuestionSchema).min(1),
});

export type ExtractedQuestions = z.infer<typeof ExtractedQuestionsSchema>;
export type ExtractedQuestionItem = z.infer<typeof ExtractedQuestionSchema>;

export interface ExtractQuestionsInput {
  image: Buffer;
  mimeType: string;
  grade: number;
  term: Term;
  subject: Subject;
}

export interface GradeHomeworkInput {
  image: Buffer;
  mimeType: string;
  grade: number;
  term: Term;
  subject: Subject;
}

export interface ExtractFromImageInput {
  image: Buffer;
  mimeType: string;
  grade: number;
  term: Term;
  schema: 'word-list' | 'exercise-from-photo';
}

export const PinyinAnnotationSchema = z.object({
  char: z.string().min(1).max(2),
  pinyin: z.string().min(1).max(8),
  /** Model's own claim that the char has several common readings. */
  polyphonic: z.boolean().optional(),
  /** Other common readings, for the human review list. */
  alternatives: z.array(z.string().min(1).max(8)).optional(),
});

export const PinyinAnnotationsSchema = z.object({
  entries: z.array(PinyinAnnotationSchema).min(1),
});

export type PinyinAnnotations = z.infer<typeof PinyinAnnotationsSchema>;
export type PinyinAnnotation = z.infer<typeof PinyinAnnotationSchema>;

/**
 * Text-only capability (no image) used by the offline seed builder:
 * 生字 + textbook 组词 → pinyin. The 组词 disambiguate 多音字 readings.
 */
export interface AnnotatePinyinInput {
  chars: Array<{ char: string; words: string[] }>;
  grade: number;
  term: Term;
}

export const SimilarQuestionSchema = z.object({
  questionType: z.string().min(1),
  prompt: z.string().min(1),
  expectedAnswer: z.string().min(1),
  equation: EquationSchema,
  // Models sometimes emit 2 as a string or 0/4; clamp rather than reject the batch.
  difficulty: z.coerce
    .number()
    .int()
    .transform((n) => Math.min(3, Math.max(1, n)) as 1 | 2 | 3),
});

export const SimilarQuestionsSchema = z.object({
  questions: z.array(SimilarQuestionSchema).min(1),
});

export type SimilarQuestions = z.infer<typeof SimilarQuestionsSchema>;
export type SimilarQuestion = z.infer<typeof SimilarQuestionSchema>;

/** Variant exercises for one wrong record, aimed at one knowledge point. */
export interface GenerateSimilarInput {
  wrongRecord: DiagnosableWrongRecord;
  knowledgePoint: KnowledgePoint;
  count: number;
  grade: number;
  term: Term;
}

export const ThinkingQuestionSchema = z.object({
  /** 1-based index into the requests; 0 when the model left it out. */
  request: z.coerce.number().int().catch(0),
  prompt: z.string().trim().min(1),
  expectedAnswer: z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => v.length > 0),
  solution: z.string().trim().min(1),
  equation: EquationSchema,
});

export type ThinkingQuestion = z.infer<typeof ThinkingQuestionSchema>;

// One malformed item must not throw away the rest of a batch already paid for.
export const ThinkingQuestionsSchema = z.object({
  questions: z
    .array(z.unknown())
    .transform((items) =>
      items.flatMap((item) => {
        const parsed = ThinkingQuestionSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      }),
    )
    .refine((items) => items.length > 0, '没有一道题的格式正确'),
});

export type ThinkingQuestions = z.infer<typeof ThinkingQuestionsSchema>;

export interface ThinkingRequest {
  topic: { name: string; description: string };
  difficulty: 1 | 2 | 3;
  count: number;
  /** Largest number the question may mention. */
  maxNumber: number;
  /** Why earlier attempts at this request were thrown away. */
  rejected?: string[];
  /** A question being replaced, so the model does not write it again. */
  avoid?: string;
}

/** Deliberately nothing about the child: grade and topics are all the model needs. */
export interface ThinkingQuestionsInput {
  grade: number;
  requests: ThinkingRequest[];
}

export type { Bbox, HomeworkQuestionType };
