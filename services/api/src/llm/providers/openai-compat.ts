// Shared OpenAI-compatible Chat Completions client.
// Both 火山方舟 (doubao) and 阿里云百炼 (qwen) speak the same protocol, so the
// fetch + retry/timeout plumbing lives here; providers only build messages and
// validate the parsed result.

/** OpenAI wire shape of an assistant tool call; `arguments` is a JSON string. */
export interface WireToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string | ContentPart[] }
  | {
      role: 'assistant';
      // Null is what the spec uses for a pure tool-call turn.
      content: string | ContentPart[] | null;
      tool_calls?: WireToolCall[];
    }
  | { role: 'tool'; tool_call_id: string; content: string };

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
  maxCompletionTokens?: number;
  /** Provider-specific request fields, e.g. the switch that turns deep thinking off. */
  extraBody?: Record<string, unknown>;
  /** Total HTTP attempts. Lower it where every attempt is worth real money. */
  maxAttempts?: number;
  timeoutMs?: number;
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
    ...opts.extraBody,
  };
  if (opts.maxCompletionTokens !== undefined) {
    body.max_completion_tokens = opts.maxCompletionTokens;
  }
  if (opts.jsonObject) {
    body.response_format = { type: 'json_object' };
  }

  const maxAttempts = opts.maxAttempts ?? MAX_RETRIES;
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? TIMEOUT_MS);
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
      if (attempt < maxAttempts - 1) {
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
  const fence = /^```(?:json)?\s*\n?([\s\S]*?)\n?```/i.exec(trimmed);
  return firstJsonValue((fence?.[1] ?? trimmed).trim());
}

// Qwen sometimes appends a sentence after the JSON, which JSON.parse rejects.
function firstJsonValue(s: string): string {
  const open = s[0];
  if (open !== '{' && open !== '[') return s;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return s.slice(0, i + 1);
  }
  return s;
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema object for the arguments. */
  parameters: Record<string, unknown>;
}

export interface ParsedToolCall {
  id: string;
  name: string;
  /** Raw JSON string as sent by the model; the caller validates it. */
  arguments: string;
}

export interface ToolCompletionOptions extends ChatCompletionOptions {
  tools: ToolSpec[];
  toolChoice?: 'auto' | 'required' | 'none';
}

export interface ToolCompletion {
  content: string | null;
  toolCalls: ParsedToolCall[];
}

interface ToolCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  error?: { message?: string };
}

/** Pure so it can be unit-tested without fetch. */
export function parseToolCompletion(data: ToolCompletionResponse): ToolCompletion {
  const message = data.choices?.[0]?.message;
  const toolCalls: ParsedToolCall[] = [];
  for (const [i, c] of (message?.tool_calls ?? []).entries()) {
    const name = c.function?.name;
    if (!name) continue;
    toolCalls.push({
      // Some compat gateways omit ids; the follow-up tool message needs one to point at.
      id: c.id || `call_${i}`,
      name,
      arguments: c.function?.arguments ?? '',
    });
  }
  const content = message?.content ? message.content : null;
  if (content === null && toolCalls.length === 0) {
    throw new Error('LLM returned neither content nor tool calls');
  }
  return { content, toolCalls };
}

/**
 * Chat completion with OpenAI-style function calling. Separate from
 * chatCompletion because that one's contract is "string content or throw".
 */
export async function chatCompletionWithTools(
  opts: ToolCompletionOptions,
): Promise<ToolCompletion> {
  const url = `${opts.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0,
    tools: opts.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    })),
    tool_choice: opts.toolChoice ?? 'auto',
  };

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
      const data = (await res.json()) as ToolCompletionResponse;
      if (!res.ok) {
        throw new Error(data.error?.message ?? `LLM HTTP ${res.status}`);
      }
      return parseToolCompletion(data);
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
