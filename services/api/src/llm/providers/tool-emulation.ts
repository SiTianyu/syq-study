// Function-calling emulation over plain JSON mode, for a provider whose
// `tools` support is missing or unreliable (flag: *_TOOLS_MODE=json). The agent
// loop only ever sees ChatMessage[] in and ToolCompletion out, so it cannot
// tell which path ran.
import { nanoid } from 'nanoid';
import { stripJsonFence, type ChatMessage, type ToolCompletion, type ToolSpec } from './openai-compat.js';

export function emulationInstructions(tools: ToolSpec[]): string {
  const list = tools
    .map((t) => `- ${t.name}：${t.description}\n  参数 JSON Schema：${JSON.stringify(t.parameters)}`)
    .join('\n');
  return `你可以调用下列工具。每次回复只能输出一个 JSON 对象（不要 markdown 代码块），格式：
{"tool":"工具名","args":{...}}

可用工具：
${list}`;
}

/** Rewrite tool_calls / tool messages as plain assistant/user turns. */
export function toEmulatedMessages(messages: ChatMessage[], tools: ToolSpec[]): ChatMessage[] {
  const nameById = new Map<string, string>();
  const out: ChatMessage[] = [];
  for (const m of messages) {
    if (m.role === 'system') {
      out.push({ role: 'system', content: `${m.content as string}\n\n${emulationInstructions(tools)}` });
    } else if (m.role === 'assistant') {
      const call = m.tool_calls?.[0];
      if (!call) {
        out.push({ role: 'assistant', content: m.content ?? '' });
        continue;
      }
      nameById.set(call.id, call.function.name);
      let args: unknown = {};
      try {
        args = JSON.parse(call.function.arguments);
      } catch {
        // Keep the model's own malformed text out of the replay; the error reply that follows explains it.
      }
      out.push({
        role: 'assistant',
        content: JSON.stringify({ tool: call.function.name, args }),
      });
    } else if (m.role === 'tool') {
      out.push({
        role: 'user',
        content: `工具 ${nameById.get(m.tool_call_id) ?? m.tool_call_id} 的返回结果：\n${m.content}`,
      });
    } else {
      out.push(m);
    }
  }
  return out;
}

/** Parse a `{"tool","args"}` reply; anything else comes back as plain content. */
export function parseEmulatedReply(raw: string): ToolCompletion {
  try {
    const parsed = JSON.parse(stripJsonFence(raw)) as { tool?: unknown; args?: unknown };
    if (typeof parsed.tool === 'string' && parsed.tool) {
      return {
        content: null,
        toolCalls: [
          {
            id: `emu_${nanoid(8)}`,
            name: parsed.tool,
            arguments: JSON.stringify(parsed.args ?? {}),
          },
        ],
      };
    }
  } catch {
    // fall through: the loop nudges the model to call a tool.
  }
  return { content: raw, toolCalls: [] };
}

export async function runEmulatedTurn(
  input: { messages: ChatMessage[]; tools: ToolSpec[] },
  complete: (messages: ChatMessage[]) => Promise<string>,
): Promise<ToolCompletion> {
  const raw = await complete(toEmulatedMessages(input.messages, input.tools));
  return parseEmulatedReply(raw);
}
