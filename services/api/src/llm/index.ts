import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { imageExtractCache } from './cache.js';
import { DoubaoProvider } from './providers/doubao.js';
import type { ExtractFromImageInput, ExtractedWordList } from './types.js';

export interface LlmProvider {
  extractFromImage(input: ExtractFromImageInput): Promise<ExtractedWordList>;
}

export function getProvider(): LlmProvider {
  switch (config.LLM_PROVIDER) {
    case 'doubao':
    default:
      return new DoubaoProvider();
  }
}

export function imageCacheKey(image: Buffer, grade: number, term: string): string {
  const hash = createHash('sha256').update(image).digest('hex');
  return `extract:${hash}:${grade}:${term}`;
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
