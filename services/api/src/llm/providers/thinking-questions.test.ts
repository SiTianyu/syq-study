import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../config.js';
import type { ThinkingQuestionsInput } from '../types.js';
import { DoubaoProvider } from './doubao.js';
import { QwenProvider } from './qwen.js';

const INPUT: ThinkingQuestionsInput = {
  grade: 3,
  requests: [{ topic: { name: '和差问题', description: '和与差' }, difficulty: 2, count: 6, maxNumber: 200 }],
};

const reply = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }));
const QUESTION = { request: 1, prompt: '题', solution: '解', expectedAnswer: 3 };

const original = { ...config };
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  Object.assign(config, { ARK_API_KEY: 'test', DASHSCOPE_API_KEY: 'test' });
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  Object.assign(config, original);
  vi.unstubAllGlobals();
});

const sentBody = () => JSON.parse(String(fetchMock.mock.calls[0]![1]!.body)) as Record<string, unknown>;

describe.each([
  ['doubao', new DoubaoProvider(), 'ARK_TEXT_MODEL', { thinking: { type: 'disabled' } }],
  ['qwen', new QwenProvider(), 'QWEN_TEXT_MODEL', { enable_thinking: false }],
] as const)('%s generateThinkingQuestions', (_name, provider, modelKey, thinkingOff) => {
  it('turns thinking off, caps output, honors the text model and drops malformed items', async () => {
    Object.assign(config, { [modelKey]: 'cheap-model' });
    fetchMock.mockResolvedValueOnce(reply(JSON.stringify({ questions: [QUESTION, { prompt: '缺字段' }] })));
    const { questions } = await provider.generateThinkingQuestions(INPUT);
    expect(questions).toEqual([{ ...QUESTION, expectedAnswer: '3' }]);
    expect(sentBody()).toMatchObject({ model: 'cheap-model', max_completion_tokens: 3500, ...thinkingOff });
  });

  it('sends at most two requests when the transport keeps failing', async () => {
    fetchMock.mockRejectedValue(new Error('fetch failed'));
    await expect(provider.generateThinkingQuestions(INPUT)).rejects.toThrow('fetch failed');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not resend after an unreadable reply', async () => {
    fetchMock.mockResolvedValue(reply('不是 JSON'));
    await expect(provider.generateThinkingQuestions(INPUT)).rejects.toThrow(SyntaxError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
