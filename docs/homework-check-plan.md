# 作业检查 + 通用错题本 — 实施说明（草案）

> **状态：已批准（APPROVED）** — 2026-05-25 实施第三期。  
> 路线图摘要见 [`PLAN.md`](./PLAN.md) §第三期。AI 子系统约定见 [`ai-plan.md`](./ai-plan.md)。工程约束见 [`CLAUDE.md`](../CLAUDE.md)。

### 已拍板（评审前已确认）

| 事项 | 决定 |
|------|------|
| `wrong_answers` 旧表 | **DROP**，**不迁移**历史数据 |
| 错题本唯一表 | **`wrong_records`**（练习 `source=practice` + 作业 `source=homework`） |
| API | 仅 `GET /api/wrong-records`；**移除** `/api/wrong-answers` |
| 共享类型 | **`WrongRecord`** 替代 `WrongAnswer` |
| 科目 | V1 `chinese`；`subject` 字段预留扩展 |
| 展示 | 原图叠 ✓/✗ + 可编辑列表；**列表为准** |
| 确认门控 | 家长确认后才写入错题本 |
| **HEIC / HEIF** | **客户端**选图后转 **JPEG** 再上传；与二期导入共用 `ImagePicker` + `heic2any`；**服务端不存、不解码**原图 HEIC |

---

## 1. 要解决什么问题

| 现状 | 目标 |
|------|------|
| 只能拍图**提取字词入库**（二期导入） | 拍**已完成的作业**，判断每道题对错 |
| 错题本绑定 `wrong_answers.char_id`，UI 只显示字 ID | 错题本按**题**记录：题型、题干、孩子答案、来源（练习 / 作业） |
| 错题来自 App 内四种模板练习 | 作业里的组词、填空、造句、听写、看拼音写字等都可进错题本 |
| 无家长确认门控 | **必须家长确认**后才写入错题本，可改 AI 判分 |

**本期不做**：整页作文点评、口算专用批改器、NAS 存原图、举一反三（留第四期，见 PLAN §第四期）。

---

## 2. 用户流程

```mermaid
sequenceDiagram
  participant Parent as 家长端
  participant API as 后端_Fastify
  participant LLM as 豆包视觉
  participant DB as SQLite

  Parent->>API: 上传作业照片
  API->>LLM: gradeHomework
  LLM-->>API: 逐题 JSON（对错、bbox 等）
  API->>DB: 草稿 homework_review + items
  API-->>Parent: reviewId + 题目列表
  Parent->>Parent: 原图叠 ✓/✗ + 列表改判
  Parent->>API: 确认
  API->>DB: 错题写入 wrong_records
```

1. 首页 → **检查作业** → 拍照/选图/粘贴（复用 [`ImagePicker`](../apps/mobile/components/ImagePicker.tsx) + [`image-compress.ts`](../apps/mobile/lib/image-compress.ts) 的 HEIC→JPEG，见 §8.3）。
2. 等待 AI 批改 → 进入**确认页**：
   - **上方**：作业原图，按题在归一化坐标上叠绿色 ✓ / 红色 ✗（无坐标则仅列表显示）。
   - **下方**：可编辑列表（题型、题干、孩子答案、标准答案、对错开关）。
3. 家长点 **「确认并加入错题本」** → 仅 **判错** 的题写入 `wrong_records`。
4. **错题本** 展示练习错题 + 作业错题，带题型与来源标签。

---

## 3. 与现有模块的关系

| 模块 | 关系 |
|------|------|
| 二期 `extract-from-image`（`schema=word-list`） | **独立**。导入字词 ≠ 批改作业；不共用业务路由。 |
| 练习 `POST /api/attempts` | 错题改写入 `wrong_records`（`source=practice`）；**不再使用** `wrong_answers`。 |
| 第四期 `generate-similar` | 本期不接；后续可改为按 `wrongRecordId` + `WrongRecord` 触发。 |
| `Exercise` 联合类型 | **不改**。作业 `question_type` 比练习四种类型**更宽**，在 shared 单独定义。 |

---

## 4. 数据模型（SQLite）

### 4.1 `homework_reviews` — 一次批改会话

| 字段 | 说明 |
|------|------|
| `id` | nanoid |
| `student_id` | FK |
| `subject` | 默认 `'chinese'`；预留 `'math'` 等 |
| `grade`, `term` | 与 student 一致，供 prompt |
| `status` | `draft` \| `confirmed` \| `cancelled` |
| `image_sha256` | 缓存 key；**V1 不在服务端存原图**（叠图用客户端本地 URI） |
| `created_at`, `confirmed_at` | |

### 4.2 `homework_review_items` — 单道题

| 字段 | 说明 |
|------|------|
| `id`, `review_id`, `sort_index` | |
| `question_type` | 见下表 |
| `prompt` | 题干（印刷体描述） |
| `student_answer` | 孩子手写/填写内容 |
| `expected_answer` | 参考答案 |
| `is_correct` | AI 初判；家长可在确认前修改 |
| `char_id` | 可空；能关联字库则填，便于以后复习/举一反三 |
| `bbox` | JSON：`{ x, y, w, h }` 相对宽高 0–1；可空 |

**语文 V1 `question_type` 枚举（可扩展）**

| 值 | 含义 |
|----|------|
| `word-formation` | 组词 |
| `fill-blank` | 填空 |
| `sentence` | 造句 |
| `dictation` | 听写 |
| `pinyin-to-char` | 看拼音写字 |
| `reading` | 阅读相关小题 |
| `other` | 兜底 |

### 4.3 `wrong_records` — 通用错题本

| 字段 | 说明 |
|------|------|
| `id`, `student_id` | |
| `source` | `practice` \| `homework` |
| `subject` | 与上同，默认 `chinese` |
| `question_type` | 作业或练习题型 |
| `char_id` | 可空 |
| `title` | 列表摘要，如「填空：春___天」 |
| `prompt`, `given_answer`, `expected_answer` | |
| `homework_item_id`, `attempt_id` | 溯源，可空 |
| `miss_count`, `last_missed_at`, `next_review_at`, `resolved_at` | 复习间隔逻辑与现 `wrong_answers` 相同（实现时平移到本表） |

**废弃 `wrong_answers`（不迁移历史数据）**：

- `schema.sql` 直接建 `wrong_records`（及 homework 两表），**不再创建** `wrong_answers`；无独立 migration 脚本，建库即为最新结构。
- **不拷贝**旧 `wrong_answers` 行；错题本从空表开始，仅新产生的练习/作业错题进入 `wrong_records`。
- [`attempts.ts`](../services/api/src/routes/attempts.ts)、[`exercises.ts`](../services/api/src/routes/exercises.ts) 只读/写 `wrong_records`。
- API：**删除** `GET /api/wrong-answers`，仅保留 `GET /api/wrong-records`；[`wrong-answers.ts`](../services/api/src/routes/wrong-answers.ts) 移除。
- 共享类型：`WrongAnswer` 改为 **`WrongRecord`**（见 §5）。

---

## 5. 共享类型（`packages/shared`）

新增 `homework.ts`（并从 `index.ts` 导出）：

- `HomeworkReview`, `HomeworkReviewItem`, `GradeHomeworkResponse`
- `WrongRecord`, `WrongRecordSource`, `Subject`, `HomeworkQuestionType`

移除或替换 [`wrong-answer.ts`](../packages/shared/src/wrong-answer.ts) 中的 **`WrongAnswer`** — 全仓库改为 `WrongRecord`（含 mobile `api.ts`、错题本屏、第四期 `GenerateSimilarInput`）。

**原则**（对齐 CLAUDE.md）：前后端只引用 shared，禁止复制类型。

### 实施后 SQLite 表一览（9 张业务表）

| 表 | 说明 |
|----|------|
| students, chars, words, word_chars, sentences, attempts | 保留 |
| homework_reviews, homework_review_items | 新增 |
| wrong_records | 新增（唯一错题本） |
| ~~wrong_answers~~ | **删除** |

---

## 6. LLM 设计

### 6.1 新方法

在 [`LlmProvider`](../services/api/src/llm/index.ts) 增加：

```ts
gradeHomework(input: {
  image: Buffer;
  mimeType: string;
  studentId: string;
  grade: number;
  term: 'first' | 'second';
  subject: 'chinese'; // 后续扩展
}): Promise<GradedHomework>;
```

实现位置：[`providers/doubao.ts`](../services/api/src/llm/providers/doubao.ts) + [`providers/qwen.ts`](../services/api/src/llm/providers/qwen.ts)（`LLM_PROVIDER` 选择，两者共用 [`providers/openai-compat.ts`](../services/api/src/llm/providers/openai-compat.ts)）+ [`prompts/grade-homework.ts`](../services/api/src/llm/prompts/grade-homework.ts)。

### 6.2 输出 JSON（Zod 校验）

```json
{
  "items": [
    {
      "questionType": "fill-blank",
      "prompt": "春___天",
      "studentAnswer": "冬",
      "expectedAnswer": "夏",
      "isCorrect": false,
      "relatedChar": "春",
      "bbox": { "x": 0.12, "y": 0.34, "w": 0.08, "h": 0.04 }
    }
  ]
}
```

- `temperature: 0`；`response_format: json_object`（仅 doubao；qwen-vl 兼容模式不稳，改用提示词 + `stripJsonFence()` 去围栏再解析）
- 校验失败重试一次；仍失败返回 502，由 UI 提示重拍或手改
- 缓存：`grade:${sha256(image)}:${grade}:${term}`，24h LRU（与二期 extract 分开 key）

### 6.3 与 `ai-plan.md` 的关系

- 模型继续 **`doubao-seed-2-0-pro`**（或备用 `qwen3-vl-plus`，`LLM_PROVIDER=qwen`），不走独立 OCR
- `gradeEssay` / `gradeMath` 仍为更后续迭代；本期用统一 `gradeHomework` + 宽 `question_type` 覆盖语文作业

---

## 7. HTTP API

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/homework-reviews/grade` | multipart `image` + `studentId`；**仅接受已转码的 JPEG/PNG 等**（见 §8.3）；LLM → 写 draft → 返回 review + items |
| GET | `/api/homework-reviews/:id` | 拉草稿/已确认会话 |
| PATCH | `/api/homework-reviews/:id/items` | 家长批量改 items（对错、答案、题型） |
| POST | `/api/homework-reviews/:id/confirm` | `is_correct=false` 的 item → `wrong_records`；`status=confirmed` |
| DELETE | `/api/homework-reviews/:id` | 取消草稿（可选） |
| GET | `/api/wrong-records?studentId=` | 错题本列表（含练习+作业） |

速率限制：沿用 `/api/llm/*` 或 homework 路由挂 `@fastify/rate-limit`（按 `studentId` 30/min）。

---

## 8. 前端（Expo）

| 路由 | 文件 | 职责 |
|------|------|------|
| 入口 | [`app/index.tsx`](../apps/mobile/app/index.tsx) 新卡片 | 「检查作业」 |
| 上传 | `app/homework/check.tsx` | ImagePicker → `api.gradeHomework` |
| 确认 | `app/homework/review/[id].tsx` | `HomeworkImageOverlay` + 列表 + 确认按钮 |
| 错题本 | 重写 [`app/wrong-book.tsx`](../apps/mobile/app/wrong-book.tsx) | `wrong-records` API |

[`lib/api.ts`](../apps/mobile/lib/api.ts) 增加 homework / wrong-records 方法。

### 8.1 叠图组件要点

- Web：`Image` + 绝对定位 ✓/✗，`left/top/width/height` = `bbox * 100%`
- Native：同样结构；bbox 缺失的题目只在列表标出
- **列表为准**：bbox 仅辅助，AI 位置可能偏 5–10%

### 8.2 本地状态

确认页需保留客户端 `imageUri`（V1 服务端不存图）；`reviewId` 走 API。

### 8.3 HEIC / HEIF 图片支持

iPhone 相册、隔空投送、Mac「照片」导出常见 **`.heic` / `.heif`**。浏览器无法用 `createImageBitmap` 直接解码，必须在 **App 内先转 JPEG** 再调用 `POST /api/homework-reviews/grade`（豆包视觉同样只收 JPEG/PNG data URL）。

| 层级 | 约定 |
|------|------|
| **选型** | Web：`heic-to`（libheif 1.21，Chrome）+ WebKit 原生 + `heic2any` 兜底；Native：`expo-image-manipulator` |
| **入口** | [`ImagePicker`](../apps/mobile/components/ImagePicker.tsx)：文件选择、拖拽、粘贴；`accept` 含 `image/heic`、`image/heif`、`.heic` |
| **识别** | 除 `file.type` 外，按扩展名 `.heic` / `.heif` 识别（macOS 拖拽常为空 MIME） |
| **压缩** | [`compressImageWeb`](../apps/mobile/lib/image-compress.ts)：`heic2any` → `createImageBitmap` → canvas → **JPEG**；输出 Blob 必须带 `type: image/jpeg` |
| **上传** | [`api.gradeHomework`](../apps/mobile/lib/api.ts)：`FormData` 使用 `File(..., { type: 'image/jpeg' })` 或 RN `{ uri, type: 'image/jpeg' }`，文件名 `homework.jpg` |
| **后端** | [`homework-reviews.ts`](../services/api/src/routes/homework-reviews.ts) 白名单为 `image/jpeg` 等；**不**在 Node 侧引入 HEIC 解码库；若收到未转码 HEIC → **400**，提示在 App 内上传 |
| **叠图** | 确认页 `imageUri` 为转码后的本地 JPEG（Web 为 `blob:` URL），与上传字节一致 |

**实施注意（第三期补丁）**

- 拖拽：勿仅用 `file.type.startsWith('image/')`，否则空 MIME 的 HEIC 会被忽略。
- 与导入共用 `ImagePicker` / `image-compress` / `appendImageField` 时，**检查作业与字词导入行为须一致**。

```mermaid
flowchart LR
  HEIC[用户选 HEIC]
  Picker[ImagePicker]
  Conv[heic2any 或 Native JPEG]
  Up[FormData image/jpeg]
  API[POST homework-reviews/grade]
  HEIC --> Picker --> Conv --> Up --> API
```

---

## 9. 实施顺序（评审通过后）

| 步骤 | 内容 | 可验证 |
|------|------|--------|
| 1 | `schema.sql`：三新表 + `wrong_records`（无 `wrong_answers`、无 migration）+ 改 attempts/exercises | 新做错题进错题本 |
| 2 | `gradeHomework` + POST grade + prompt 单测 | curl/Postman 返回 JSON |
| 3 | PATCH + confirm API | 确认后 DB 有 `wrong_records` |
| 4 | `homework/check` + `review`（先列表，后叠图） | Web 手测一页作业 |
| 5 | 错题本 UI + 首页入口 | 来源/题型可见 |
| 6 | 更新 `ai-plan.md` §8 验收项；NAS 手测 | |
| 7 | **HEIC 加固**（§8.3）：拖拽/FormData MIME、验收项手测 | Web 拖拽 `.heic` 可批改 |

预估 **1–1.5 周**（与 PLAN 一致）；步骤 7 可与 4–5 并行，工作量不到 1 天。

---

## 10. 验收标准

- [ ] 拍一页一年级语文作业（含手写）→ 图上可见 ✓/✗（有 bbox 的题）+ 列表可改一条错判
- [ ] 家长 **确认后** 错题本出现对应条目，`source=homework`，带 `question_type` 与可读 `title`
- [ ] **未确认** 关闭页面 → 错题本无新增（或仅 draft，不污染错题本）
- [ ] 练习做错一题 → 写入 `wrong_records`（`source=practice`），抽题 30% 复习权重正常
- [ ] 升级后库中无 `wrong_answers` 表；`GET /api/wrong-answers` 返回 404
- [ ] 同一张作业图 24h 内重传 → 日志 cache hit（可选）
- [ ] Web（Chrome）+ iOS Simulator 各走通上传
- [ ] **HEIC（§8.3）**：Web 下用 iPhone/ Mac 的 `.heic` — **文件选择**、**拖拽到上传区** 均可进入确认页；Network 中 multipart 为 `image/jpeg`；失败时 UI 有明确提示（非静默忽略）
- [ ] iOS：相册选 HEIC 作业照 → Native 压缩为 JPEG URI → 批改成功

---

## 11. 风险与约束（必须遵守）

1. **禁止一键全自动入库** — 与二期 import 相同，家长确认是硬门控。
2. **LLM 仅后端** — `ARK_API_KEY` / `DASHSCOPE_API_KEY` 不进 App（CLAUDE.md）。
3. **隐私** — 作业图上传 LLM 厂商（豆包/字节，或备用 Qwen/阿里云）；设置页增加一句说明（可与二期共用文案）。
4. **bbox 不准** — UI 与文档明确「以列表为准」。
5. **科目扩展** — 仅改 `subject` + prompt 分支，不改表结构主键设计。
6. **HEIC** — 必须在客户端转 JPEG 再上传；不在 NAS/Node 存原图 HEIC；`heic2any` 失败时提示换 JPG 或重试，勿假定服务端能解 HEIC。

---

## 12. 评审时请拍板的事项

1. **V1 是否在服务端存作业原图？** 当前方案：不存，仅 `image_sha256` + 客户端叠图。若需要「过一周再看同一张图」，需 NAS 卷存图 + 静态 URL。
2. **错题本是否合并展示练习 + 作业？** ✅ 已拍板：合并列表，用 `source` 标签区分。
3. **确认后是否允许「整单撤销」？** V1 可不做；错题单条 `resolved_at` 沿用练习逻辑即可。

---

## 13. 评审通过后

1. 在本文顶部把 **DRAFT** 改为 **APPROVED** 并注明日期。  
2. 更新 `CLAUDE.md` 中 Homework 一行状态为 in progress。  
3. 按 §9 顺序实施，PR/提交按仓库习惯直接进 `main`。
