// C0 probe: does each provider's OpenAI-compatible endpoint support function
// calling the way the diagnosis loop needs it? Run with `pnpm probe:tools`.
// Uses raw fetch (one attempt, no retry) so a failure shows the real status.
import { deflateSync, crc32 } from 'node:zlib';
import { config } from '../config.js';

interface Target {
  name: string;
  baseUrl: string;
  model: string;
  apiKey: string | undefined;
}

const targets: Target[] = [
  { name: 'doubao', baseUrl: config.ARK_BASE_URL, model: config.ARK_MODEL, apiKey: config.ARK_API_KEY },
  { name: 'qwen', baseUrl: config.QWEN_BASE_URL, model: config.QWEN_MODEL, apiKey: config.DASHSCOPE_API_KEY },
];

const tools = [
  {
    type: 'function',
    function: {
      name: 'echo',
      description: '把给定文字原样返回。',
      parameters: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
    },
  },
];

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** 64x64 solid red PNG; big enough that providers do not reject it as too small. */
function redPng(): string {
  const size = 64;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill([255, 0, 0]).flat())]);
  const raw = Buffer.concat(Array(size).fill(row));
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

interface Msg {
  content?: string | null;
  tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
}

async function call(t: Target, messages: unknown[]): Promise<Msg> {
  const res = await fetch(`${t.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t.apiKey}` },
    body: JSON.stringify({ model: t.model, messages, tools, tool_choice: 'auto', temperature: 0 }),
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await res.json()) as { choices?: Array<{ message?: Msg }>; error?: { message?: string } };
  if (!res.ok) throw new Error(`HTTP ${res.status} ${data.error?.message ?? ''}`.trim());
  const msg = data.choices?.[0]?.message;
  if (!msg) throw new Error('no message');
  return msg;
}

async function check(fn: () => Promise<string>): Promise<string> {
  try {
    return await fn();
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    const cause = err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : '';
    return `FAIL ${m}${cause}`.slice(0, 120);
  }
}

async function probe(t: Target): Promise<Record<string, string>> {
  if (!t.apiKey) return { 'a tool_calls': 'SKIP no key', 'b multi-turn': 'SKIP', 'c tools+image': 'SKIP' };

  const userMsg = { role: 'user', content: '请调用 echo 工具，text 参数为 hello。' };
  let first: Msg | undefined;

  const a = await check(async () => {
    first = await call(t, [userMsg]);
    const c = first.tool_calls?.[0];
    if (c?.function.name !== 'echo') throw new Error('no echo tool_call');
    JSON.parse(c.function.arguments);
    return 'pass';
  });

  const b = await check(async () => {
    const c = first?.tool_calls?.[0];
    if (!c) throw new Error('skipped: (a) failed');
    const next = await call(t, [
      userMsg,
      { role: 'assistant', content: first?.content ?? null, tool_calls: first?.tool_calls },
      { role: 'tool', tool_call_id: c.id, content: 'hello' },
    ]);
    if (!next.content && !next.tool_calls?.length) throw new Error('empty follow-up');
    return 'pass';
  });

  const cc = await check(async () => {
    const msg = await call(t, [
      {
        role: 'user',
        content: [
          { type: 'text', text: '看图，然后调用 echo 工具，text 参数填图片的主要颜色（英文）。' },
          { type: 'image_url', image_url: { url: redPng() } },
        ],
      },
    ]);
    if (msg.tool_calls?.[0]?.function.name !== 'echo') throw new Error('no echo tool_call');
    return 'pass';
  });

  return { 'a tool_calls': a, 'b multi-turn': b, 'c tools+image': cc };
}

const results: Record<string, Record<string, string>> = {};
for (const t of targets) {
  results[t.name] = await probe(t);
}
console.table(results);
