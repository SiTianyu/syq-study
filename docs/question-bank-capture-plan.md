# 题库录题（拍照 + 文字/图片入库）— 实施说明（草案）

> **状态：已实现（IMPLEMENTED）** — 设备 / NAS 验证待做（见 §7）。
> 路线图摘要见 [`PLAN.md`](./PLAN.md) §第四期（本能力是「举一反三」的素材底座）。
> AI 子系统约定见 [`ai-plan.md`](./ai-plan.md)。作业检查见 [`homework-check-plan.md`](./homework-check-plan.md)。工程约束见 [`CLAUDE.md`](../CLAUDE.md)。

## 已拍板（评审前已确认）

| 事项 | 决定 |
|------|------|
| 合并方式 | **同一张 `wrong_records` 表**，新增 `source='manual'`；**独立「题库」页** 只看手动录入题，**错题本**收窄为 `practice`+`homework` |
| 图片持久化 | **存磁盘 + 静态路由**：文件落到 NAS 卷（紧挨 SQLite db），新增 `GET /api/images/:id` 读取；DB 只存引用，保持小巧易备份 |
| LLM 预填 | **拍照后 LLM 自动提取**题干 + 参考答案预填，进入可编辑预览（仍允许手动改 / 留空 / 纯图片） |
| Provider | 复用 `LlmProvider` 接口，新增 `extractQuestions`，在 `openai-compat.ts` 实现一次，豆包/Qwen 共用（**不绕过接口**） |

---

## 1. 要解决什么问题

| 现状 | 目标 |
|------|------|
| 能拍图**提取字词入库**（二期）、能拍**作业判对错**（三期） | 能拍**一道题目**，连同文字/图片一起**录入题库** |
| 图片只发给 LLM、**用完即弃**（仅留 sha256），无图片服务路由 | 图片**落盘持久化**，列表/复习可回看原图 |
| `wrong_records.source` 仅 `practice` / `homework` | 新增 `manual`：手动录入的题目也是题库的一员 |
| 无「题库」录题入口 | 首页新增**题库 · 录题**，3 步流程：拍照 → 预览改 → 入库 |

**本期不做**：举一反三本身（仍是第四期 `generateSimilar` 的 501 stub）；作业原图持久化（三期约定不存，本期只为新录题流程存图）。

> **第四期衔接提醒**：`GenerateSimilarInput` 现在要求非空 `char: Char`，而手动录入题可能**没有 `charId`**。第四期需容忍 `charId` 为空。本期不改，仅记录在案。

---

## 2. 用户流程

```mermaid
sequenceDiagram
  participant Parent as 家长端
  participant API as 后端_Fastify
  participant LLM as 多模态视觉
  participant FS as NAS磁盘
  participant DB as SQLite

  Parent->>API: 上传题目照片 (POST /api/questions/extract)
  API->>LLM: extractQuestions
  LLM-->>API: 逐题 JSON（题干、参考答案、题型）
  API-->>Parent: questions[]（不落盘）
  Parent->>Parent: 预览页编辑题干/答案/题型（或纯手动）
  Parent->>API: 确认 (POST /api/questions, multipart 图片 + questions)
  API->>FS: saveImage → images/<id>
  API->>DB: images 行 + 每题一条 wrong_records(source=manual, image_id)
  API-->>Parent: 已创建记录 → 回到题库列表（带缩略图）
```

1. 首页 → **题库 · 录题** → `/question-bank`（列表）→ 「录题」。
2. 拍照/选图/粘贴（复用 [`ImagePicker`](../apps/mobile/components/ImagePicker.tsx) + 客户端 JPEG 压缩 / HEIC→JPEG）。
3. 调 `POST /api/questions/extract`，LLM 预填题目 → 进入**预览页**编辑（题干、参考答案、题型，可增删条目；亦可走「手动录入」跳过 LLM，仅存图）。
4. 确认 → `POST /api/questions` 落盘图片 + 写 `wrong_records(source='manual')`。
5. **题库**列表显示缩略图（`GET /api/images/:id`）+ 题干/答案。**错题本**不显示这些手动题。

镜像现有 [`app/library/{import,preview,add}.tsx`](../apps/mobile/app/library/) 三步结构；图片在前两步留在客户端，**确认时只上传一次**，避免产生孤儿图片。

---

## 3. 数据模型

`services/api/src/db/schema.sql`：

```sql
-- 新表
CREATE TABLE IF NOT EXISTS images (
  id         TEXT PRIMARY KEY,
  sha256     TEXT NOT NULL,
  mime       TEXT NOT NULL,
  byte_size  INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- wrong_records 改动：
--   source CHECK 增加 'manual'
--   新增 image_id 列
ALTER ... source TEXT NOT NULL CHECK (source IN ('practice','homework','manual'))
image_id TEXT REFERENCES images(id) ON DELETE SET NULL
```

> ⚠️ **改 CHECK 约束 + 加列无法靠 `CREATE TABLE IF NOT EXISTS` 完成**。按本项目约定（无迁移，三期靠 reset）：
> ```
> pnpm --filter @syq/api reset --seed   # 破坏性：清空所有表 + 重灌 grade1 seed
> ```
> 若 NAS 上已有真实错题数据需保留，**先停下讨论**一次性 `ALTER`/重建表，再 reset。

共享类型 `packages/shared`：

- `src/wrong-record.ts`：`WrongRecordSource` 加 `'manual'`；`WrongRecord` 加 `imageId: string | null`。
- `src/question-bank.ts`（新）：
  - `ExtractedQuestion { questionType: string; prompt: string; expectedAnswer: string; relatedChar?: string }`
  - `ExtractQuestionsResult { questions: ExtractedQuestion[] }`
  - `CreateQuestionsInput { studentId: string; questions: ExtractedQuestion[] }`（图片走 multipart，不进 JSON）
- 重建：`pnpm --filter @syq/shared build`。

---

## 4. 后端

### 4.1 图片存储
- `src/config.ts`：新增 `IMAGE_DIR`（可选），默认 = `dirname(DATABASE_PATH)/images`，自动落在同一 NAS 持久卷。
- `src/images/store.ts`（新）：`saveImage(buf, mime) → { id }`（写 `IMAGE_DIR/<id>`、插 `images` 行、按 sha256 去重）、`loadImage(id) → { path, mime } | null`；首次用时 `mkdir -p`。
- `src/routes/images.ts`（新）：`GET /:id` → 查 `images` 取 mime，`createReadStream` + `reply.type(mime)` 流式返回。**不用** `@fastify/static`（文件名无扩展名，mime 来自 DB）。

### 4.2 LLM
- `src/llm/types.ts`：`ExtractQuestionsInput`、`ExtractedQuestionSchema`（zod）、`ExtractedQuestions`。
- `src/llm/index.ts`：`LlmProvider` 加 `extractQuestions`；加 `extractQuestionsCached`（复用 `extractFromImageCached`/`gradeHomeworkCached` 的 LRU+TTL + sha256 缓存键模式）。
- `src/llm/providers/openai-compat.ts`：实现 `extractQuestions` —— 提示词让视觉模型从**印刷题目**照片提取题干 + 每题参考答案（**不判分**，区别于 `gradeHomework` 的已写答案照片）；复用本文件已有的 JSON 解析助手。

### 4.3 路由 `src/routes/questions.ts`（新，prefix `/api/questions`）
- `POST /extract`：multipart `image` → 校验 mime（`resolveImageMime`）→ `extractQuestionsCached` → 返回 `ExtractQuestionsResult`，**不落盘**。LLM 错误用 `formatLlmClientError` 映射 503/502（同作业批改）。
- `POST /`：multipart `image` + 文本字段 `studentId` + 文本字段 `questions`（JSON 串，用现有 `fieldValue` 解析）→ `saveImage` → 每题插一条 `wrong_records(source='manual', image_id, char_id`（复用 `resolveCharId` 思路`)`，`title` 用类似 `itemTitle` 的标签）→ 返回已创建记录。
- `GET /?studentId=`：列 `wrong_records WHERE source='manual'`（题库）。
- `src/routes/wrong-records.ts`：GET 增加可选 `?source=`（逗号分隔）过滤，错题本传 `practice,homework`。
- `src/server.ts`：注册 `registerImageRoutes`（`/api/images`）+ `registerQuestionRoutes`（`/api/questions`）。

---

## 5. 前端 `apps/mobile`

- `lib/api.ts`：新增 `extractQuestions(image)`、`createQuestions(image, { studentId, questions })`（均 multipart，复用 `appendImageToFormData`，文本字段在文件前，如 `gradeHomework`）、`questionBank(studentId)`、`imageUrl(id)`；`wrongRecords()` 加 `source` 参数。
- `app/question-bank/index.tsx`（新）：题库列表（`api.questionBank` + 缩略图）+「录题」按钮。
- `app/question-bank/capture.tsx`（新）：`ImagePicker` → `api.extractQuestions` → 带图与题目跳预览；「手动录入」跳过 LLM。
- `app/question-bank/preview.tsx`（新）：题目可编辑列表（增删条目，镜像 [`app/homework/review/[id].tsx`](../apps/mobile/app/homework/review/) 的条目编辑）+ 图片预览 → `api.createQuestions` → 回列表。图片用小型 Zustand store `store/question-capture.ts` 在屏间传递（镜像二期导入 store）。
- `app/wrong-book.tsx`：改为 `api.wrongRecords(student.id, { source: 'practice,homework' })`。
- `app/index.tsx`：新增「题库 · 录题」卡片 → `/question-bank`。

---

## 6. 文档与部署

- `docs/nas-deployment.md`：说明 `images/` 目录须在持久卷上（默认从 `DATABASE_PATH` 派生）；如覆盖则在 env 表补 `IMAGE_DIR`。
- `docs/PLAN.md` / `CLAUDE.md`：登记本能力与第四期 `charId` 为空的注意事项。

---

## 7. 验收

1. `pnpm --filter @syq/shared build && pnpm -r typecheck && pnpm --filter @syq/api test`。
2. `pnpm --filter @syq/api reset --seed` → `pnpm --filter @syq/api dev`。
3. `pnpm --filter @syq/mobile start` → iOS 模拟器（+ Expo Web 验拖拽/粘贴）。
4. 拍照录题打通：拍照 → LLM 预填 → 编辑 → 确认 → 题库列表出现并显示缩略图（`GET /api/images/:id` 返回字节）；另验一条**手动（无 LLM）**记录。
5. 错题本仍只显示练习/作业（不含手动）；练习答错仍进错题本。
6. 重启 API（NAS `docker restart` 或本地重启）后图片仍能从磁盘加载 —— 持久化检查。
