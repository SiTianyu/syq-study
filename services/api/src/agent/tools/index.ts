import type { z } from 'zod';
import type { ToolSpec } from '../../llm/providers/openai-compat.js';
import { zodToJsonSchema } from '../json-schema.js';
import type { AgentTool, ToolContext, ToolOutcome } from '../types.js';
import { askParent } from './ask-parent.js';
import { checkAnswerTool } from './check-answer.js';
import { finish } from './finish.js';
import { generateVariants } from './generate-variants.js';
import { getLearningContext } from './get-learning-context.js';
import { recordDiagnosis } from './record-diagnosis.js';

export interface RegisteredTool {
  spec: ToolSpec;
  /** Validates `raw` against the tool's zod schema, then runs it. */
  invoke(ctx: ToolContext, raw: unknown): Promise<ToolOutcome>;
}

function register<A>(tool: AgentTool<A>): RegisteredTool {
  return {
    spec: {
      name: tool.name,
      description: tool.description,
      parameters: zodToJsonSchema(tool.parameters),
    },
    async invoke(ctx, raw) {
      const parsed = tool.parameters.safeParse(raw);
      if (!parsed.success) {
        return { type: 'error', content: `参数无效：${formatIssues(parsed.error)}` };
      }
      return tool.run(ctx, parsed.data);
    },
  };
}

function formatIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
}

const registered = [
  register(getLearningContext),
  register(checkAnswerTool),
  register(askParent),
  register(generateVariants),
  register(recordDiagnosis),
  register(finish),
];

export const toolRegistry: ReadonlyMap<string, RegisteredTool> = new Map(
  registered.map((t) => [t.spec.name, t]),
);

export const toolSpecs: ToolSpec[] = registered.map((t) => t.spec);
