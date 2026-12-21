import { createHash } from 'node:crypto';
import type { Exercise, Subject } from '@syq/shared';
import { config } from '../config.js';
import { extractQuestionsCache, gradeHomeworkCache, imageExtractCache } from './cache.js';
import { DoubaoProvider } from './providers/doubao.js';
import { QwenProvider } from './providers/qwen.js';
import type {
  AnnotatePinyinInput,
  ExtractFromImageInput,
  ExtractQuestionsInput,
  ExtractedQuestions,
  ExtractedWordList,
  GenerateSimilarInput,
  GradeHomeworkInput,
  GradedHomework,
  PinyinAnnotations,
} from './types.js';

export interface LlmProvider {
  /** Phase 2: image → structured chars/words. */
  extractFromImage(input: ExtractFromImageInput): Promise<ExtractedWordList>;
  /** Phase 3: homework photo → per-question grading. */
  gradeHomework(input: GradeHomeworkInput): Promise<GradedHomework>;
  /** Phase 3.5: printed-question photo → per-question prompt + reference answer. */
  extractQuestions(input: ExtractQuestionsInput): Promise<ExtractedQuestions>;
  /**
   * Seed tooling: 生字 + 组词 → pinyin. Text-only, called offline by
   * `seed/build-grade2.ts`; no cache wrapper because it never serves a request.
   */
  annotatePinyin(input: AnnotatePinyinInput): Promise<PinyinAnnotations>;
  /** Phase 4: wrong record → similar exercises. Stubbed in phase 3. */
  generateSimilar(input: GenerateSimilarInput): Promise<Exercise[]>;
}

let providerInstance: LlmProvider | null = null;

export function getProvider(): LlmProvider {
  if (providerInstance) return providerInstance;
  let provider: LlmProvider;
  switch (config.LLM_PROVIDER) {
    case 'qwen':
      provider = new QwenProvider();
      break;
    case 'doubao':
    default:
      provider = new DoubaoProvider();
  }
  providerInstance = provider;
  return provider;
}

export function imageCacheKey(image: Buffer, grade: number, term: string): string {
  const hash = createHash('sha256').update(image).digest('hex');
  return `extract:${hash}:${grade}:${term}`;
}

export function gradeCacheKey(
  image: Buffer,
  grade: number,
  term: string,
  subject: Subject,
): string {
  const hash = createHash('sha256').update(image).digest('hex');
  return `grade:${hash}:${grade}:${term}:${subject}`;
}

export function questionsCacheKey(
  image: Buffer,
  grade: number,
  term: string,
  subject: Subject,
): string {
  const hash = createHash('sha256').update(image).digest('hex');
  return `questions:${hash}:${grade}:${term}:${subject}`;
}

export async function extractFromImageCached(
  input: ExtractFromImageInput,
  log?: { info: (obj: object, msg: string) => void },
): Promise<{ result: ExtractedWordList; cacheHit: boolean }> {
  const key = imageCacheKey(input.image, input.grade, input.term);
  const cached = imageExtractCache.get(key) as ExtractedWordList | undefined;
  if (cached) {
    log?.info({ key }, 'llm cache hit');
    return { result: cached, cacheHit: true };
  }
  const provider = getProvider();
  const result = await provider.extractFromImage(input);
  imageExtractCache.set(key, result);
  return { result, cacheHit: false };
}

export async function gradeHomeworkCached(
  input: GradeHomeworkInput,
  log?: { info: (obj: object, msg: string) => void },
): Promise<{ result: GradedHomework; cacheHit: boolean }> {
  const key = gradeCacheKey(input.image, input.grade, input.term, input.subject);
  const cached = gradeHomeworkCache.get(key) as GradedHomework | undefined;
  if (cached) {
    log?.info({ key }, 'llm grade cache hit');
    return { result: cached, cacheHit: true };
  }
  const provider = getProvider();
  const result = await provider.gradeHomework(input);
  gradeHomeworkCache.set(key, result);
  return { result, cacheHit: false };
}

export async function extractQuestionsCached(
  input: ExtractQuestionsInput,
  log?: { info: (obj: object, msg: string) => void },
): Promise<{ result: ExtractedQuestions; cacheHit: boolean }> {
  const key = questionsCacheKey(input.image, input.grade, input.term, input.subject);
  const cached = extractQuestionsCache.get(key) as ExtractedQuestions | undefined;
  if (cached) {
    log?.info({ key }, 'llm questions cache hit');
    return { result: cached, cacheHit: true };
  }
  const provider = getProvider();
  const result = await provider.extractQuestions(input);
  extractQuestionsCache.set(key, result);
  return { result, cacheHit: false };
}
