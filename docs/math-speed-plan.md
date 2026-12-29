# 数学速算训练营 (Math Speed) 实施计划

状态：**待批准 (PENDING)**，未写任何代码。

需求来源：《Math Speed — 数学速算训练营》。它作为现有「数学」板块里的一个新入口，与「思维题」并列。

## 0. 与原需求不同的地方

| 原需求 | 本方案 | 原因 |
|---|---|---|
| Next.js + Tailwind | 沿用 Expo + Fastify + SQLite | 这是加进现有应用；学生、错题本、NAS 部署都能复用 |
| 正确率稳定约 95% 再提速 | 按最近 30 题判断（≥29 对） | 一轮只有 10 题，9/10 是 90%，单轮判断不出 95% |
| 限时挑战 | 静默计时，不显示倒计时 | 倒计时给 8 岁孩子压力，和需求的文案原则冲突 |
| L5 含 400÷25、1000÷125 | 默认不出，家长手动开启 | 超纲较多 |

## 1. 需求分析与风险

**教学难度**（按人教版进度）：

- 2～9 口诀是二年级上册，表内除法是二年级下册。现在是 12 月，L2 会略超前。
- 26×4、48×5（两位数乘一位数）是三年级内容；125×8、99×6、36×25 更靠后。L4、L5 按「拓展」标注，不解锁也算完成主线。
- 104÷4 不是表内除法，归到 L4 之后。
- 拆分乘法依赖两位数进位加法（80+24）。进 L4 前应先确认加法过关，否则错的是加法，记的是乘法。所以拆分题按步骤记录错在哪一步。

**产品风险**：

- L3 的核心算式只有几个，10 题必然重复。要配变式：4×25、□×4=100、100÷4。
- 凑整题背下答案就能过，需要填空和逆运算来验证理解。
- 系统键盘在 iPad 上遮挡算式，用屏内数字键盘。
- 游戏化做太多会拖慢出题节奏。MVP 只做星星、进度条、一句鼓励语和一个原创小助手（先用 emoji 占位），不做复杂动画。

## 2. 信息架构与页面流程

```
开始练习 → 数学
  ├─ 速算训练营 (/math/drill)
  │    ├─ 学习地图：L1～L5，每级若干小关
  │    ├─ 今日练习（系统推荐的一轮）
  │    ├─ 错题复习
  │    └─ 学习报告
  └─ 思维题 · 打印练习卷 (/math/worksheets，现有功能原样搬过来)
```

一轮流程：选关 →（首次进入先看技巧讲解 + 跟练）→ 10 题 → 结算 → 下一关 / 再练 / 回地图。

答题页：进度、大号算式、数字键盘、提交 / 提示 / 跳过。

- 答错：显示分步解法，孩子点「知道了」继续。同类题在后面 2～3 题出现，仍算在 10 题内。
- 用提示后答对：算「提示后会」，不计入解锁正确率。
- 跳过：按未答对处理，进复习队列，界面不显示“失败”。
- 计时不含看提示和看解析的时间。

结算页：正确题数、正确率、总用时、星星、错题数、推荐下一步。

## 3. TypeScript 数据模型

`packages/shared/src/math-drill.ts`：

```ts
export type DrillSkill =
  | 'times-table' | 'table-division' | 'round-product' | 'split-multiply' | 'special-number';

export type DrillForm = 'result' | 'missing-factor' | 'missing-divisor' | 'missing-dividend';

export interface DrillStep {
  equation: string;          // "20×4=80"
  note?: string;             // "先算整十"
}

export interface DrillQuestion {
  id: string;
  levelId: string;           // "L1-2"
  skill: DrillSkill;
  form: DrillForm;
  factKey: string;           // "6x8"，交换律两种写法共用
  prompt: string;            // "8×□=48"
  answer: number;
  steps: DrillStep[];
}

export type DrillErrorType =
  | 'neighbor-fact'          // 6×8 答 42 或 54
  | 'added-instead'          // 6×8 答 14
  | 'split-partial'          // 只算了 20×4
  | 'addition-slip'          // 拆对了，合并加错
  | 'skipped' | 'other';

export interface DrillAnswer {
  questionId: string;
  given: number | null;
  durationMs: number;
  hintUsed: boolean;
}

export interface DrillRoundResult {
  correct: number;
  total: number;
  durationMs: number;
  stars: 1 | 2 | 3;
  wrong: DrillQuestion[];
  unlockedLevelId?: string;
  nextLevelId: string;
}
```

## 4. 题目生成器

`services/api/src/math/drill/`，全部是纯函数，随机源作为参数传入，便于测试。

- 每种题型一个生成器：`(level, factKeys, random) => DrillQuestion[]`。
- `levels.ts` 是唯一的关卡配置表（数字范围、题型比例、解锁条件）。加新题型 = 一个生成器文件 + 一条配置。
- 每道题生成后用现有的 `math/arithmetic.ts` `checkArithmetic` 校验答案。
- 不调用 LLM。

接口：

- `POST /api/math/drill/rounds`：生成一轮并存库（含答案）。客户端即时判分。
- `POST /api/math/drill/rounds/:id/submit`：提交整轮，服务端重新判分，写记录、错题、进度。重复提交不重复计数。
- `GET /api/math/drill/progress`、`GET /api/math/drill/report`。
- `POST /api/math/drill/reset` `{ studentId }`：从第一关重新开始，返回新的进度；学生不存在返回 404。

整轮提交意味着中途退出的那一轮不记录。提交失败时结算页保留数据并提供重试。

## 5. 关卡与训练算法

| 级 | 小关 |
|---|---|
| L1 口诀新手 | 2/5 → 3/4 → 6/7 → 8/9 → 混合与填空 |
| L2 计算达人 | 除法（2～5）→ 除法（6～9）→ 缺数填空 → 乘除配对 |
| L3 凑整高手 | 50×2、50×6 → 25×4 → 25×8 → 混合逆运算 |
| L4 巧算专家 | 两位×一位不进位 → 26×4 类 → 48×5 类 |
| L5 心算大师 | 125×8 → 接近整十整百 → 混合巧算 |

- **解锁**：单轮 10 题全部不用提示答对，或本关连续 2 轮合计 ≥18/20。复习轮和家长提前开的轮次不计。速度不参与解锁。地图和结算页显示下一轮需要答对几题。
- **星星**：完成 1 星，≥9/10 两星，全对 3 星。
- **提速**：最近 30 题 ≥29 对之后才显示速度目标，目标是超过自己以前的中位用时，不和固定秒数比。
- **组卷**：10 题里约 6 题当前关、2 题到期错题、2 题薄弱或偏慢的 factKey。没有到期或薄弱项时用当前关补足。
- **家长手动选择**：任意关卡可直接进入练习，但不因此解锁后续关卡。
- **从第一关重新开始**：「家长选关」打开后可见，需二次确认。之后解锁、推荐关卡、星星、做过的轮次（讲解页重新出现）和下一轮目标只按重置后生成的轮次算；重置前生成、重置后才提交的轮次也不算。薄弱题和提速比较同样只看重置后的作答。错题本、能力记录和复习队列保留，到期题照常出现。不删除、不修改任何记录。

## 6. 记录、错题复习与持久化

只新增表，**不需要 reset**：

- `math_drill_rounds`：student_id、level_id、题目 JSON、created_at、submitted_at。
- `math_drill_answers`：round_id、student_id、skill、level_id、fact_key、prompt、expected、given、correct、hint_used、duration_ms、error_type、answered_at。
- `math_drill_reviews`：(student_id, fact_key)、stage、next_review_at。
- `math_drill_retired_rounds`：round_id、reset_at。重置时把该学生当时已有的轮次记进来（只追加）。按轮次而不是时间划界，同一毫秒内也不会算错。

进度、星星、报告都从 `math_drill_answers` 计算，不单独存一份。

错题同时写入现有 `wrong_records`（`source='practice'`、`subject='math'`、`question_type='drill'`），同一道未解决的题只累加次数，做法同 `db/english-wrong-records.ts`。复习间隔复用 `REVIEW_INTERVALS_MS`，连续答对后拉长间隔直至解决。这样现有错题本直接能看到。

MVP **不写** `assessment_records`：能力档案每个知识点只看最近 20 条证据，几轮口诀就会把思维题和诊断的证据挤掉。以后若要接入，按「每轮每知识点一条」汇总写入。

## 7. 目录结构

```
packages/shared/src/math-drill.ts
services/api/src/math/drill/
  levels.ts  times-table.ts  division.ts  round-product.ts
  split-multiply.ts  compose-round.ts  progress.ts  error-type.ts
services/api/src/db/math-drills.ts
services/api/src/routes/math-drills.ts
apps/mobile/app/math/
  index.tsx            (两个入口)
  worksheets.tsx       (原 index.tsx)
  drill/index.tsx  drill/learn/[levelId].tsx  drill/play.tsx
  drill/result.tsx  drill/report.tsx
apps/mobile/components/NumberPad.tsx  StepBreakdown.tsx
```

## 8. 阶段、测试与验收

开工前先把当前未提交的改动提交掉，避免混在一起。
每阶段都要过 `pnpm -r typecheck` 和 `pnpm --filter @syq/api test`。移动端没有自动化测试，界面手工验收。

| 阶段 | 内容 | 自动测试 | 验收 |
|---|---|---|---|
| 1 | 类型、关卡配置、L1/L2 生成器 | 固定随机源；答案经 `checkArithmetic`；数字范围；一轮内不重复 | 全部小关都能出满 10 题 |
| 2 | 表、接口、判分、错题 | 路由测试：出题、提交、重复提交、错题累加 | 重启服务后记录仍在 |
| 3 | 地图、答题页、数字键盘、结算 | 类型检查 | 孩子在 iPad 上无人帮助完成一轮 |
| 4 | 解锁、组卷、错题复习 | 单轮全对解锁；全对但用过提示不解锁；17/20 不解锁、18/20 解锁；速度不影响；到期题进卷 | 做错的题之后再次出现 |
| 5 | L3、L4 与分步讲解 | 拆分步骤相加等于答案；错误类型判定 | 26×4 讲解页孩子能看懂并跟练 |
| 6 | 学习报告 | 按天时长、各模块正确率、平均用时 | 与实际做题记录一致 |

阶段 1～5 覆盖需求里的 MVP 10 项。L5、AI 诊断接入、角色美术放在之后。
