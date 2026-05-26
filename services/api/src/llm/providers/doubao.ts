import { config } from '../../config.js';
import { buildExtractWordListPrompt } from '../prompts/extract-word-list.js';
import {
  ExtractedWordListSchema,
  type ExtractFromImageInput,
  type ExtractedWordList,
} from '../types.js';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string };
}

const MAX_RETRIES = 3;
const TIMEOUT_MS = 60_000;

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

export class DoubaoProvider {
  private get apiKey(): string {
    const key = config.ARK_API_KEY;
    if (!key) {
      throw new Error('LLM_NOT_CONFIGURED: set ARK_API_KEY in environment');
    }
    return key;
  }

  private async chat(
    messages: ChatMessage[],
    opts: { temperature?: number; jsonObject?: boolean } = {},
  ): Promise<string> {
    const url = `${config.ARK_BASE_URL.replace(/\/$/, '')}/chat/completions`;
    const body: Record<string, unknown> = {
      model: config.ARK_MODEL,
      messages,
      temperature: opts.temperature ?? 0,
    };
    if (opts.jsonObject) {
      body.response_format = { type: 'json_object' };
    }

    let lastErr: Error | null = null;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        const data = (await res.json()) as ChatCompletionResponse;
        if (!res.ok) {
          throw new Error(data.error?.message ?? `LLM HTTP ${res.status}`);
        }
        const content = data.choices?.[0]?.message?.content;
        if (!content) throw new Error('LLM returned empty content');
        return content;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        if (attempt < MAX_RETRIES - 1) {
          await sleep(500 * 2 ** attempt);
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr ?? new Error('LLM request failed');
  }

  async extractFromImage(input: ExtractFromImageInput): Promise<ExtractedWordList> {
    const dataUrl = `data:${input.mimeType};base64,${input.image.toString('base64')}`;
    const sysPrompt = buildExtractWordListPrompt({
      grade: input.grade,
      term: input.term,
    });

    const run = async (temperature: number) => {
      const raw = await this.chat(
        [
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
        ],
        { temperature, jsonObject: true },
      );
      const parsed = JSON.parse(raw) as unknown;
      return ExtractedWordListSchema.parse(parsed);
    };

    try {
      return await run(0);
    } catch {
      return await run(0);
    }
  }
}
