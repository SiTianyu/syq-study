# 诊断 Agent（Phase C）计划与实现记录

状态：后端已实现（未提交）；真机 / 真模型端到端验证待做。前端未开始。

## 目标

对一道错题，由 LLM 通过工具调用循环给出诊断（知识点 + 错误类型 + 把握），必要时请家长口头追问，生成变式题验证；掌握度始终由程序根据 `assessment_records` 计算，Agent 不能设置。

## 数据

只新增表（`db/schema.sql`，`CREATE TABLE IF NOT EXISTS`，无需 reset）：

- `diagnosis_sessions`：状态 `running | awaiting_parent | completed | failed`，Agent 结论（知识点 / 错误类型 / 把握）与给家长的总结。
- `agent_steps`：`UNIQUE(session_id, seq)`，循环的唯一事实来源；角色 `assistant | tool | parent_input | nudge`。每轮从这里重建 messages，因此暂停、重启后可继续。
- `diagnosis_probes`：家长代问的问题与结果。
- `variant_exercises`：变式题与作答结果。

## 循环（`agent/loop.ts`）

重建 messages → `provider.runAgentTurn` → zod 校验参数 → 执行工具 → 追加 step。终止条件：`finish`；工具返回 suspend（`ask_parent` → `awaiting_parent`）；模型调用超过 8 次（跨暂停累计）则 `failed`。参数无效 / 未知工具 / 工具报错都作为 tool 消息回给模型重试（也计入步数）。Provider 异常 → `failed` + `formatLlmClientError` 文案。

工具（`agent/tools/*`）：`get_learning_context`、`check_answer`、`ask_parent`、`generate_variants`、`record_diagnosis`、`finish`。

## API

- `POST /api/diagnoses` → 202 `{sessionId}`，后台运行；同一错题进行中返回 409。
- `GET /api/diagnoses/:id`
- `POST /api/diagnoses/:id/probes`：全部问题回答后追加一条 `parent_input` 并恢复循环。
- `PATCH /api/diagnoses/:id`：家长订正，追加 `diagnosed_by='parent'` 的 assessment。
- `POST /api/diagnoses/:id/variants/:vid`：追加 `source='variant'` assessment；全部答对则 `wrong_records.resolved_at` 置位。
- `POST /api/llm/generate-similar`：无状态版变式题生成。

## C0 探针结果（`pnpm --filter @syq/api probe:tools`）

测试 OpenAI 兼容模式下：(a) 返回 `tool_calls`；(b) 多轮（assistant `tool_calls` + `role:'tool'`）可接受并给出后续回复；(c) `tools` 与图片 content part 同请求。

| provider | (a) tool_calls | (b) 多轮 | (c) tools+图片 |
|---|---|---|---|
| qwen `qwen3-vl-plus`（DashScope） | pass | pass | pass |
| doubao `doubao-seed-2-0-pro`（Ark） | 未测 | 未测 | 未测 |

doubao 未测的原因：本机 `.env` 没有 `ARK_API_KEY`，且 `ark.cn-beijing.volces.com` 从当前网络不可达（curl 连接失败）。

处理：两个 provider 都按 OpenAI 规范实现原生 tool calling（`chatCompletionWithTools`）。另有 JSON 模式模拟（`providers/tool-emulation.ts`），由环境变量开关，默认 native：`ARK_TOOLS_MODE=json` / `QWEN_TOOLS_MODE=json`。Loop 不感知区别。doubao 在可访问 Ark 的网络下重跑探针；若有任何一项失败，设 `ARK_TOOLS_MODE=json`。

## 已知取舍

- 并行 tool_calls 只保留第一个（每个保留的调用必须有对应 tool 消息）。
- 题目照片在每轮从图片库重新读取并附在首条 user 消息，不存入 step。
- 数学变式题答案由程序复核（`check_answer`），不一致的丢弃；程序无法解析的题型（应用题等）原样保留。
- 家长订正只在被订正的知识点内覆盖同题证据（沿用 `applyParentOverrides` 的按知识点计算）；若订正到另一个知识点，Agent 原知识点上的那条失败证据仍然保留。
