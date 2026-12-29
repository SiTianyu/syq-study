import { config } from '../../config.js';
import type { LlmProvider } from '../index.js';
import { buildAnnotatePinyinPrompt } from '../prompts/annotate-pinyin.js';
import { buildExtractQuestionsPrompt } from '../prompts/extract-questions.js';
import { buildExtractWordListPrompt } from '../prompts/extract-word-list.js';
import { buildGradeHomeworkPrompt } from '../prompts/grade-homework.js';
import { buildSimilarPrompt } from '../prompts/similar.js';
import { buildThinkingQuestionsPrompt, thinkingMaxTokens } from '../prompts/thinking-questions.js';
import {
  chatCompletion,
  chatCompletionWithTools,
  stripJsonFence,
  type ChatMessage,
  type ToolCompletion,
  type ToolSpec,
} from './openai-compat.js';
import { runEmulatedTurn } from './tool-emulation.js';
import {
  ExtractedQuestionsSchema,
  ExtractedWordListSchema,
  GradedHomeworkSchema,
  PinyinAnnotationsSchema,
  SimilarQuestionsSchema,
  ThinkingQuestionsSchema,
  type AnnotatePinyinInput,
  type ExtractFromImageInput,
  type ExtractQuestionsInput,
  type ExtractedQuestions,
  type ExtractedWordList,
  type GenerateSimilarInput,
  type GradeHomeworkInput,
  type GradedHomework,
  type PinyinAnnotations,
  type SimilarQuestions,
  type ThinkingQuestions,
  type ThinkingQuestionsInput,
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
      subject: input.subject,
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

  async extractQuestions(input: ExtractQuestionsInput): Promise<ExtractedQuestions> {
    const dataUrl = `data:${input.mimeType};base64,${input.image.toString('base64')}`;
    const sysPrompt = buildExtractQuestionsPrompt({
      grade: input.grade,
      term: input.term,
      subject: input.subject,
    });

    const run = async () => {
      const raw = await this.chat([
        { role: 'system', content: sysPrompt },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: '请提取图片中的印刷题目，按 JSON 对象格式返回 questions 数组（不判对错）。',
            },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ]);
      const parsed = JSON.parse(stripJsonFence(raw)) as unknown;
      return ExtractedQuestionsSchema.parse(parsed);
    };

    try {
      return await run();
    } catch {
      return await run();
    }
  }

  async annotatePinyin(input: AnnotatePinyinInput): Promise<PinyinAnnotations> {
    const sysPrompt = buildAnnotatePinyinPrompt({
      grade: input.grade,
      term: input.term,
      chars: input.chars,
    });

    const run = async () => {
      const raw = await this.chat([
        { role: 'system', content: sysPrompt },
        { role: 'user', content: '请按 JSON 对象格式返回 entries 数组，每个生字一条。' },
      ]);
      const parsed = JSON.parse(stripJsonFence(raw)) as unknown;
      return PinyinAnnotationsSchema.parse(parsed);
    };

    try {
      return await run();
    } catch {
      return await run();
    }
  }

  async generateSimilar(input: GenerateSimilarInput): Promise<SimilarQuestions> {
    const sysPrompt = buildSimilarPrompt({
      grade: input.grade,
      term: input.term,
      subject: input.wrongRecord.subject,
      wrongRecord: input.wrongRecord,
      knowledgePoint: input.knowledgePoint,
      count: input.count,
    });

    const run = async () => {
      const raw = await this.chat(
        [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: `请按 JSON 对象格式返回 questions 数组，共 ${input.count} 道。` },
        ],
        0.4,
      );
      const parsed = JSON.parse(stripJsonFence(raw)) as unknown;
      return SimilarQuestionsSchema.parse(parsed);
    };

    try {
      return await run();
    } catch {
      return await run();
    }
  }

  // No run() retry: the caller makes at most one follow-up call, so a second retry layer
  // here would only multiply the bill.
  async generateThinkingQuestions(input: ThinkingQuestionsInput): Promise<ThinkingQuestions> {
    const { system, user } = buildThinkingQuestionsPrompt(input);
    const raw = await chatCompletion({
      baseUrl: config.QWEN_BASE_URL,
      apiKey: this.apiKey,
      model: config.QWEN_TEXT_MODEL || config.QWEN_MODEL,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0.8,
      extraBody: { enable_thinking: false },
      maxCompletionTokens: thinkingMaxTokens(input),
      maxAttempts: 2,
      timeoutMs: 120_000,
    });
    return ThinkingQuestionsSchema.parse(JSON.parse(stripJsonFence(raw)) as unknown);
  }

  async runAgentTurn(input: { messages: ChatMessage[]; tools: ToolSpec[] }): Promise<ToolCompletion> {
    if (config.QWEN_TOOLS_MODE === 'json') {
      return runEmulatedTurn(input, (messages) => this.chat(messages));
    }
    return chatCompletionWithTools({
      baseUrl: config.QWEN_BASE_URL,
      apiKey: this.apiKey,
      model: config.QWEN_MODEL,
      messages: input.messages,
      tools: input.tools,
    });
  }
}
