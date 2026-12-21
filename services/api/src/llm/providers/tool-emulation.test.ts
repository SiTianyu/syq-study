import { describe, expect, it } from 'vitest';
import type { ChatMessage, ToolSpec } from './openai-compat.js';
import { parseEmulatedReply, runEmulatedTurn, toEmulatedMessages } from './tool-emulation.js';

const tools: ToolSpec[] = [
  { name: 'echo', description: '回显', parameters: { type: 'object', properties: { text: { type: 'string' } } } },
];

const history: ChatMessage[] = [
  { role: 'system', content: 'SYS' },
  { role: 'user', content: 'go' },
  {
    role: 'assistant',
    content: null,
    tool_calls: [{ id: 'c1', type: 'function', function: { name: 'echo', arguments: '{"text":"hi"}' } }],
  },
  { role: 'tool', tool_call_id: 'c1', content: 'hi' },
];

describe('toEmulatedMessages', () => {
  it('describes the tools in the system prompt and replays calls/results as plain turns', () => {
    const out = toEmulatedMessages(history, tools);
    expect(out.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(out[0]!.content).toContain('SYS');
    expect(out[0]!.content).toContain('echo');
    expect(JSON.parse(out[2]!.content as string)).toEqual({ tool: 'echo', args: { text: 'hi' } });
    expect(out[3]!.content).toContain('工具 echo 的返回结果');
    expect(JSON.stringify(out)).not.toContain('tool_calls');
  });
});

describe('parseEmulatedReply', () => {
  it('turns {"tool","args"} into a tool call, also through a code fence', () => {
    const r = parseEmulatedReply('```json\n{"tool":"echo","args":{"text":"x"}}\n```');
    expect(r.content).toBeNull();
    expect(r.toolCalls[0]).toMatchObject({ name: 'echo', arguments: '{"text":"x"}' });
    expect(r.toolCalls[0]!.id).toMatch(/^emu_/);
  });

  it('defaults missing args to an empty object', () => {
    expect(parseEmulatedReply('{"tool":"finish"}').toolCalls[0]!.arguments).toBe('{}');
  });

  it('returns anything else as plain content', () => {
    expect(parseEmulatedReply('好的')).toEqual({ content: '好的', toolCalls: [] });
    expect(parseEmulatedReply('{"foo":1}')).toEqual({ content: '{"foo":1}', toolCalls: [] });
  });
});

describe('runEmulatedTurn', () => {
  it('sends converted messages and parses the reply', async () => {
    let seen: ChatMessage[] = [];
    const r = await runEmulatedTurn({ messages: history, tools }, async (m) => {
      seen = m;
      return '{"tool":"echo","args":{}}';
    });
    expect(seen).toHaveLength(4);
    expect(r.toolCalls[0]!.name).toBe('echo');
  });
});
