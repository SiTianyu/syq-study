// Shared OpenAI-compatible Chat Completions client.
// Both 火山方舟 (doubao) and 阿里云百炼 (qwen) speak the same protocol, so the
// fetch + retry/timeout plumbing lives here; providers only build messages and
// validate the parsed result.

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string };
}

export interface ChatCompletionOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  /** Send `response_format: { type: 'json_object' }`. Not all providers/models honor it. */
  jsonObject?: boolean;
}

const MAX_RETRIES = 3;
const TIMEOUT_MS = 60_000;

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

export async function chatCompletion(opts: ChatCompletionOptions): Promise<string> {
  const url = `${opts.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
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
          Authorization: `Bearer ${opts.apiKey}`,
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

/**
 * Strip a Markdown code fence (```json … ``` or bare ``` … ```) that some models
 * wrap JSON in. Returns the inner content trimmed; passes plain JSON through
 * unchanged. Qwen-VL needs this because it does not reliably honor
 * `response_format: json_object` in compatible mode.
 */
export function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fence = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  return (fence?.[1] ?? trimmed).trim();
}
