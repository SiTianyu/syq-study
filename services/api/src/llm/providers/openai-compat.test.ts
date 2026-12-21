import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatCompletionWithTools, parseToolCompletion, stripJsonFence } from './openai-compat.js';

describe('stripJsonFence', () => {
  it('passes plain JSON through unchanged', () => {
    const s = '{"entries":[{"char":"春"}]}';
    expect(stripJsonFence(s)).toBe(s);
  });

  it('strips a ```json fence', () => {
    const raw = '```json\n{"a":1}\n```';
    expect(stripJsonFence(raw)).toBe('{"a":1}');
  });

  it('strips a bare ``` fence', () => {
    const raw = '```\n{"a":1}\n```';
    expect(stripJsonFence(raw)).toBe('{"a":1}');
  });

  it('handles surrounding whitespace and multi-line content', () => {
    const raw = '  ```json\n{\n  "a": 1\n}\n```  ';
    expect(stripJsonFence(raw)).toBe('{\n  "a": 1\n}');
  });

  it('leaves content with no closing fence intact (trimmed)', () => {
    const raw = '  {"a":1}  ';
    expect(stripJsonFence(raw)).toBe('{"a":1}');
  });

  it.each([
    ['trailing prose', '{"a":1}\n\n以上是生成的题目。'],
    ['trailing prose after a fence', '```json\n{"a":1}\n```\n说明：略'],
    ['braces and quotes inside strings', '{"a":"x}\\"{y"}\n备注'],
  ])('drops %s after the JSON value', (_name, raw) => {
    expect(() => JSON.parse(stripJsonFence(raw))).not.toThrow();
  });

  it('keeps arrays whole when followed by prose', () => {
    expect(JSON.parse(stripJsonFence('[{"a":1},{"a":2}]\n好了'))).toEqual([{ a: 1 }, { a: 2 }]);
  });
});

describe('parseToolCompletion', () => {
  it('extracts tool calls and keeps arguments as the raw string', () => {
    const r = parseToolCompletion({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [{ id: 'c1', function: { name: 'echo', arguments: '{"text":"hi"}' } }],
          },
        },
      ],
    });
    expect(r).toEqual({
      content: null,
      toolCalls: [{ id: 'c1', name: 'echo', arguments: '{"text":"hi"}' }],
    });
  });

  it('returns plain content when there are no tool calls', () => {
    expect(parseToolCompletion({ choices: [{ message: { content: '好的' } }] })).toEqual({
      content: '好的',
      toolCalls: [],
    });
  });

  it('invents an id when a gateway omits it, and skips nameless calls', () => {
    const r = parseToolCompletion({
      choices: [
        {
          message: {
            tool_calls: [{ function: { name: 'echo', arguments: '{}' } }, { id: 'x', function: {} }],
          },
        },
      ],
    });
    expect(r.toolCalls).toEqual([{ id: 'call_0', name: 'echo', arguments: '{}' }]);
  });

  it('throws on an empty reply', () => {
    expect(() => parseToolCompletion({ choices: [{ message: { content: '' } }] })).toThrow();
    expect(() => parseToolCompletion({})).toThrow();
  });
});

describe('chatCompletionWithTools', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts tools + tool_choice in OpenAI format and parses the reply', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        choices: [
          { message: { content: null, tool_calls: [{ id: 'c1', function: { name: 'echo', arguments: '{"text":"hi"}' } }] } },
        ],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await chatCompletionWithTools({
      baseUrl: 'https://llm.example.test/v1/',
      apiKey: 'k',
      model: 'm',
      messages: [
        { role: 'user', content: 'go' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'c0', type: 'function', function: { name: 'echo', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'c0', content: 'done' },
      ],
      tools: [{ name: 'echo', description: 'd', parameters: { type: 'object', properties: {} } }],
    });

    expect(result.toolCalls[0]).toMatchObject({ id: 'c1', name: 'echo' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe('https://llm.example.test/v1/chat/completions');
    const body = JSON.parse(init.body) as Record<string, unknown>;
    expect(body.tool_choice).toBe('auto');
    expect(body.tools).toEqual([
      { type: 'function', function: { name: 'echo', description: 'd', parameters: { type: 'object', properties: {} } } },
    ]);
    expect((body.messages as Array<{ role: string }>).map((m) => m.role)).toEqual(['user', 'assistant', 'tool']);
  });
});
