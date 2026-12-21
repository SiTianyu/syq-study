import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mocked so the provider has a key/model/base without a real .env, and so
// errors.ts (if pulled in) sees a qwen provider.
vi.mock('../../config.js', () => ({
  config: {
    LLM_PROVIDER: 'qwen',
    DASHSCOPE_API_KEY: 'test-key',
    QWEN_MODEL: 'qwen3-vl-plus',
    QWEN_BASE_URL: 'https://dashscope.example.test/compatible-mode/v1',
  },
}));

import { QwenProvider } from './qwen.js';

function mockChatResponse(content: string): typeof fetch {
  return vi.fn(async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content } }] }),
  })) as unknown as typeof fetch;
}

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('QwenProvider.extractFromImage', () => {
  it('parses a fenced JSON object response into entries', async () => {
    const fetchMock = mockChatResponse(
      '```json\n{"entries":[{"char":"春","pinyin":"chūn","words":["春天","春风"]}]}\n```',
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await new QwenProvider().extractFromImage({
      image: PNG_1PX,
      mimeType: 'image/png',
      grade: 1,
      term: 'first',
      schema: 'word-list',
    });

    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({ char: '春', pinyin: 'chūn' });
  });

  it('calls the DashScope endpoint with bearer auth, model, and no response_format', async () => {
    const fetchMock = mockChatResponse('{"entries":[{"char":"花","pinyin":"huā","words":["花朵"]}]}');
    vi.stubGlobal('fetch', fetchMock);

    await new QwenProvider().extractFromImage({
      image: PNG_1PX,
      mimeType: 'image/png',
      grade: 1,
      term: 'first',
      schema: 'word-list',
    });

    const [url, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(url).toBe('https://dashscope.example.test/compatible-mode/v1/chat/completions');
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-key');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.model).toBe('qwen3-vl-plus');
    // qwen-vl does not reliably honor json_object → must not be sent
    expect(body.response_format).toBeUndefined();
    // image must be inlined as a data URL
    const imagePart = body.messages[1].content.find(
      (p: { type: string }) => p.type === 'image_url',
    );
    expect(imagePart.image_url.url).toMatch(/^data:image\/png;base64,/);
  });
});

describe('QwenProvider.gradeHomework', () => {
  it('parses a plain JSON items response', async () => {
    const fetchMock = mockChatResponse(
      JSON.stringify({
        items: [
          {
            questionType: 'word-formation',
            prompt: '用「春」组词',
            studentAnswer: '春天',
            expectedAnswer: '春天',
            isCorrect: true,
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await new QwenProvider().gradeHomework({
      image: PNG_1PX,
      mimeType: 'image/png',
      grade: 1,
      term: 'first',
      subject: 'chinese',
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.isCorrect).toBe(true);
  });
});

describe('QwenProvider.generateSimilar', () => {
  it('parses a fenced questions object and clamps difficulty', async () => {
    vi.stubGlobal(
      'fetch',
      mockChatResponse(
        '```json\n{"questions":[{"questionType":"oral-calc","prompt":"7+6=□","expectedAnswer":"13","difficulty":"5"}]}\n```',
      ),
    );
    const result = await new QwenProvider().generateSimilar({
      wrongRecord: {
        id: 'w',
        studentId: 's',
        source: 'homework',
        subject: 'math',
        questionType: 'oral-calc',
        title: 't',
        prompt: '8+5=□',
        givenAnswer: '12',
        expectedAnswer: '13',
        charId: null,
        homeworkItemId: null,
        attemptId: null,
        imageId: null,
        missCount: 1,
        lastMissedAt: '',
        lastReviewedAt: null,
        resolvedAt: null,
        nextReviewAt: '',
      },
      knowledgePoint: {
        id: 'math.g1.add20',
        subject: 'math',
        grade: 1,
        term: null,
        name: '20以内加减法',
        parentId: 'math.g1',
        description: '',
        sortIndex: 0,
      },
      count: 1,
      grade: 1,
      term: 'first',
    });
    expect(result.questions).toEqual([
      { questionType: 'oral-calc', prompt: '7+6=□', expectedAnswer: '13', difficulty: 3 },
    ]);
  });
});

describe('QwenProvider.runAgentTurn', () => {
  it('returns tool calls from the native tools endpoint', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: null, tool_calls: [{ id: 'c1', function: { name: 'finish', arguments: '{}' } }] } }],
        }),
      })) as unknown as typeof fetch,
    );
    const r = await new QwenProvider().runAgentTurn({
      messages: [{ role: 'user', content: 'x' }],
      tools: [{ name: 'finish', description: 'd', parameters: { type: 'object', properties: {} } }],
    });
    expect(r.toolCalls[0]!.name).toBe('finish');
  });
});
