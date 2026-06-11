import type { Exercise } from '@syq/shared';
import { config } from '../../config.js';
import type { LlmProvider } from '../index.js';
import { buildExtractWordListPrompt } from '../prompts/extract-word-list.js';
import { buildGradeHomeworkPrompt } from '../prompts/grade-homework.js';
import { chatCompletion, stripJsonFence, type ChatMessage } from './openai-compat.js';
import {
  ExtractedWordListSchema,
  GradedHomeworkSchema,
  type ExtractFromImageInput,
  type ExtractedWordList,
  type GenerateSimilarInput,
  type GradeHomeworkInput,
  type GradedHomework,
} from '../types.js';

// 阿里云百炼 / DashScope, OpenAI-compatible mode. Fallback for networks that
// block 火山方舟. Same wire protocol as doubao, with two differences handled here:
//   1. key/model/base come from QWEN_* + DASHSCOPE_API_KEY
//   2. we do NOT send response_format json_object — Qwen-VL support for it varies
//      by model/version, so we stay model-agnostic and instead rely on the prompt's
//      "JSON 对象返回" instruction + stripJsonFence() before parsing.
export class QwenProvider implements LlmProvider {
  private get apiKey(): string {
    const key = config.DASHSCOPE_API_KEY;
    if (!key) {
      throw new Error('LLM_NOT_CONFIGURED: set DASHSCOPE_API_KEY in environment');
    }
    return key;
  }

  private async chat(messages: ChatMessage[], temperature = 0): Promise<string> {
    return chatCompletion({
      baseUrl: config.QWEN_BASE_URL,
      apiKey: this.apiKey,
      model: config.QWEN_MODEL,
      messages,
      temperature,
    });
  }

  async extractFromImage(input: ExtractFromImageInput): Promise<ExtractedWordList> {
    const dataUrl = `data:${input.mimeType};base64,${input.image.toString('base64')}`;
    const sysPrompt = buildExtractWordListPrompt({
      grade: input.grade,
      term: input.term,
    });

    const run = async () => {
      const raw = await this.chat([
        { role: 'system', content: sysPrompt },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: '请提取图片中的生字和词组，按 JSON 对象格式返回（entries 数组）。',
            },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ]);
      const parsed = JSON.parse(stripJsonFence(raw)) as unknown;
      return ExtractedWordListSchema.parse(parsed);
    };

    try {
      return await run();
    } catch {
      return await run();
    }
  }

  async gradeHomework(input: GradeHomeworkInput): Promise<GradedHomework> {
    const dataUrl = `data:${input.mimeType};base64,${input.image.toString('base64')}`;
    const sysPrompt = buildGradeHomeworkPrompt({
      grade: input.grade,
      term: input.term,
    });

    const run = async () => {
      const raw = await this.chat([
        { role: 'system', content: sysPrompt },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: '请批改这张已完成的语文作业，按 JSON 对象格式返回 items 数组。',
            },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ]);
      const parsed = JSON.parse(stripJsonFence(raw)) as unknown;
      return GradedHomeworkSchema.parse(parsed);
    };

    try {
      return await run();
    } catch {
      return await run();
    }
  }

  async generateSimilar(_input: GenerateSimilarInput): Promise<Exercise[]> {
    throw new Error('NOT_IMPLEMENTED_PHASE_4');
  }
}
