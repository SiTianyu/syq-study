import { z } from 'zod';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_PATH: z.string().default('./data/syq.db'),
  // Directory for persisted images (question-bank capture). Defaults to
  // `<dir of DATABASE_PATH>/images` so it lands on the same NAS volume as the db.
  IMAGE_DIR: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  // Path to a built Expo Web bundle (output of `expo export -p web`).
  // When set and contains index.html, Fastify serves it at `/` with SPA fallback.
  // Unset for split dev (Expo 8081 + API 3000).
  WEB_DIR: z.string().optional(),
  // Phase 2+ LLM. Provider swapped via LLM_PROVIDER (see services/api/src/llm/).
  LLM_PROVIDER: z.enum(['doubao', 'qwen']).default('doubao'),
  // doubao — 火山方舟 / Volc Ark
  ARK_API_KEY: z.string().optional(),
  ARK_MODEL: z.string().default('doubao-seed-2-0-pro'),
  // Model for text-only question writing; falls back to ARK_MODEL.
  ARK_TEXT_MODEL: z.string().optional(),
  ARK_BASE_URL: z.string().default('https://ark.cn-beijing.volces.com/api/v3'),
  // 'json' makes the provider emulate function calling via JSON mode, for a
  // model/gateway whose `tools` support fails `pnpm probe:tools`.
  ARK_TOOLS_MODE: z.enum(['native', 'json']).default('native'),
  // qwen — 阿里云百炼 / DashScope (OpenAI-compatible). Fallback when Ark is unreachable.
  DASHSCOPE_API_KEY: z.string().optional(),
  QWEN_MODEL: z.string().default('qwen3-vl-plus'),
  QWEN_TEXT_MODEL: z.string().optional(),
  QWEN_BASE_URL: z.string().default('https://dashscope.aliyuncs.com/compatible-mode/v1'),
  QWEN_TOOLS_MODE: z.enum(['native', 'json']).default('native'),
  LLM_MONTHLY_BUDGET_CNY: z.coerce.number().positive().optional(),
});

export type Config = z.infer<typeof Env>;

export const config: Config = Env.parse(process.env);
