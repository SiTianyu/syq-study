# 诊断 Agent（Phase C）计划与实现记录

状态：Phase A–D 已实现（2026-12）：数学学科、知识点/掌握度、诊断 Agent（后端 + 前端）、评测脚本。真机 / NAS / 真模型端到端验证待做。

## 目标

对一道错题，由 LLM 通过工具调用循环给出诊断（知识点 + 错误类型 + 把握），必要时请家长口头追问，生成变式题验证；掌握度始终由程序根据 `assessment_records` 计算，Agent 不能设置。

## 架构

```
错题 (wrong_records) → POST /api/diagnoses → agent/loop.ts（后台）
   ├─ provider.runAgentTurn（原生 tool calling，或 *_TOOLS_MODE=json 模拟）
   ├─ agent/tools/*（每个工具一个文件，zod 参数，注册于 tools/index.ts）
   └─ 写 agent_steps / diagnosis_probes / variant_exercises / assessment_records
assessment_records ──(程序计算)──> mastery_records ──> 画像页 / 诊断页
```

分期：A 数学学科（prompt、算式校验、学科过滤、UI 切换）；B 知识点 + append-only 评估 + 程序算掌握度 + 画像页；C 诊断 Agent 与诊断界面；D 评测脚本与文档。

原则：**AI understands, program verifies**。LLM 负责理解题意与归因；数学答案、掌握度一律由程序计算/复核。

## 数据

只新增表（`db/schema.sql`，`CREATE TABLE IF NOT EXISTS`，无需 reset）：

- `knowledge_points`：种子在 `seed/knowledge-points.json`，`applySchema` 每次启动 upsert（学科 → 年级 → 知识点三层）。
- `assessment_records`：append-only 证据行（来源 practice/homework/manual/variant/probe，`diagnosed_by` rule/llm/parent）。
- `mastery_records`：由程序按证据重算，任何 LLM / 客户端都不能写。
- `diagnosis_sessions`：状态 `running | awaiting_parent | completed | failed`，Agent 结论（知识点 / 错误类型 / 把握）与给家长的总结。
- `agent_steps`：`UNIQUE(session_id, seq)`，循环的唯一事实来源；角色 `assistant | tool | parent_input | nudge`。每轮从这里重建 messages，因此暂停、重启后可继续。
- `diagnosis_probes`：家长代问的问题与结果。
- `variant_exercises`：变式题与作答结果。

## 循环（`agent/loop.ts`）

重建 messages → `provider.runAgentTurn` → zod 校验参数 → 执行工具 → 追加 step。终止条件：`finish`；工具返回 suspend（`ask_parent` → `awaiting_parent`）；模型调用超过 8 次（跨暂停累计）则 `failed`。参数无效 / 未知工具 / 工具报错都作为 tool 消息回给模型重试（也计入步数）。Provider 异常 → `failed` + `formatLlmClientError` 文案。

工具（`agent/tools/*`，一工具一文件）：

| 工具 | 作用 |
|---|---|
| `get_learning_context` | 候选知识点 + 该生相关历史证据（不含掌握度分数、不含孩子姓名） |
| `check_answer` | 数学算式由程序复核 |
| `ask_parent` | 请家长口头问 1-2 题，暂停循环 |
| `generate_variants` | 调 `generateSimilar` 生成变式题，数学答案程序复核 |
| `record_diagnosis` | 记录知识点 + 错误类型 + 把握（仅一次） |
| `finish` | 给家长的总结，结束会话 |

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

## 掌握度规则（`learning/mastery.ts`，仅程序计算）

- 取最近 20 条证据；单条得分：答错 0、答对 100、答对但有提示 50。
- 权重 = 难度系数（1: 0.8 / 2: 1 / 3: 1.2）x 独立作答 1（否则 0.6）x 变式题 1.2 x 时间衰减（半衰期 14 天）。
- 家长订正行覆盖同 `wrong_record_id` + 题干的非家长行（两者都保留，仅计算时跳过）。
- 置信度 = min(1, 证据数 / 8)；分数 >= 80 绿、>= 60 黄、否则红。
- 掌握度不会出现在给 Agent 的任何输入里。

## 评测（`pnpm --filter @syq/api eval:diagnosis`）

`src/eval/diagnosis-cases.json` 为 20 条人工标注（10 语文 / 10 数学，一二年级）。脚本对每条用内存库跑真实 Agent 循环（`LLM_PROVIDER`），`ask_parent` 自动以 `partial` 作答，打印轨迹与知识点 / 错误类型准确率（目标 >= 80% / >= 60%），始终 exit 0。`--dry` 用脚本化假 provider，只验证管线。会花钱，不进 vitest；唯一的测试是用例合法性校验。

## 不做

- Agent 不能设置或读取掌握度分数；不做自动改分。
- 不做诊断结果缓存（`runAgentTurn` 有状态，不缓存）。
- 不做 NAS 原图归档以外的新图片持久化；不做手写输入。
- 不做并行 tool_calls；不做自动给孩子发题（变式题由家长在界面触发）。
- 不引入迁移：schema 只增表，无需 reset。

## 验证清单

- [ ] `pnpm -r typecheck` 与 `pnpm --filter @syq/api test` 通过。
- [ ] `eval:diagnosis --dry` 管线跑通；真 provider 下知识点 >= 80%、错误类型 >= 60%（人工看轨迹）。
- [ ] 端到端：拍一道数学错题 → 入错题本 → 点「诊断」→ 看到步骤进展 → 如暂停，回答家长追问 → 完成后看到知识点 / 错误类型 / 总结 → 做变式题，全部答对后错题标记已解决 → 画像页掌握度变化合理。
- [ ] 家长订正知识点 / 错误类型后画像页更新。
- [ ] 语文错题重复上述流程。
- [ ] 重启 NAS 容器后进行中 / 已完成会话可恢复读取。
- [ ] 真机（iPad）与 NAS web 各走一遍。
- [ ] TODO：在可访问火山方舟的网络与 `ARK_API_KEY` 下跑 `pnpm --filter @syq/api probe:tools`，补全 doubao 三项结果；任一项失败则设 `ARK_TOOLS_MODE=json`。

## 证据覆盖规则（已处理：不再重复计数）

同一 `wrong_record_id + prompt` 只计最高级别诊断者的行（parent > llm > rule）：`record_diagnosis` 的行取代入库（capture）时的 rule 行，家长纠正再取代 Agent 行。被取代的行仍保留（append-only），只是不参与计算（`learning/mastery.ts` `applyDiagnosisOverrides`）。局限：掌握度按知识点分别计算，若诊断/纠正选了不同的知识点，原知识点上的旧行仍会计入。