# 孩子语文学习工具 — 实施计划

## Context

孩子的一个学习工具，现在只支持语文，运行在 iPad 上，开发期在 Mac 的 iOS 模拟器中调试。核心需求：

1. **学习资料库** — 存放孩子当前阶段的字、词、课文等素材
2. **错题本 + 举一反三** — 记录做错的题，能基于错题生成同类型新题
3. **组词、造句练习** — 一年级语文的核心练习类型
4. **可成长** — 一年级 → 二年级 → … 内容和难度能逐年扩展

技术栈与基础设施约束（已确认）：
- 前端：**Expo / React Native (TypeScript)**，Mac 用 iOS Simulator 调试，iPad 用 Expo Go 真机预览
- 后端：跑在 **绿联私有云 3B75（Docker）**
- 数据：后端 SQLite + 一年级人教版生字表种子数据
- 三期推进：**MVP → 导入能力 → AI 举一反三**

`/Users/sitianyu/Dev/www/syq-study` 目前是空目录，本计划从零搭建。

---

## 总体架构


```
iPad / iOS Simulator
   │ Expo (RN + TS)
   │ 屏幕: 首页 / 学习 / 练习 / 错题本 / 设置
   │ 本地缓存: AsyncStorage (离线兜底)
   ▼ HTTP (家庭局域网, 后续可加 Tailscale)
绿联 NAS (Docker)
   │ Node 20 + Fastify + TypeScript
   │ SQLite (单文件, 挂在 NAS 卷上, 自动备份)
   │ 种子: 一年级人教版上下册生字 + 词表 (~700字)
```

为什么这套：
- Expo 在 iOS Simulator 和真机 iPad 都开箱即用，不必碰 Xcode 项目
- Fastify 比 Express 快且 schema 校验内建，TS 体验更好
- SQLite 单文件 = 备份/迁移就是 `cp`，对一个家用工具足够
- 后端在 NAS 而不是塞在 App 里，是为了三期 AI 可以由后端统一调用，避免 API key 落到前端

---

## 仓库结构

monorepo（pnpm workspaces）：

```
syq-study/
├── apps/
│   └── mobile/              # Expo app
│       ├── app/             # expo-router 屏幕
│       ├── components/
│       ├── lib/api.ts       # 后端 client
│       └── package.json
├── services/
│   └── api/                 # NAS 上跑的后端
│       ├── src/
│       │   ├── routes/
│       │   ├── db/          # SQLite + migrations
│       │   └── seed/        # 一年级生字表 JSON
│       ├── Dockerfile
│       └── package.json
├── packages/
│   └── shared/              # 共享类型 (Word, Exercise, WrongAnswer, ...)
├── docker-compose.yml       # 给 NAS 一键部署
├── mise.toml                # 工具版本（node / pnpm）— mise 接管
├── pnpm-workspace.yaml
└── package.json
```

`packages/shared` 的存在是为了**前后端共享 TS 类型** — 这个项目没它会很快开始抄类型。

### 工具链：mise

用 [mise](https://mise.jdx.dev/) 统一管理 Node 和 pnpm 版本，`cd` 进仓库自动切换：

```toml
# mise.toml
[tools]
node = "20.17.0"
pnpm = "9.12.3"
```

为什么用 mise 而不是 nvm + corepack：
- 一个文件管所有工具版本，进仓库自动切，不用手动 `nvm use`
- `mise install` 一键拉齐 — 多设备开发（Mac + 以后可能在 NAS 上 SSH 直接调试）省事
- 跨语言通用，第二期如果 OCR 用 Python/PaddleOCR，同一个 `mise.toml` 加一行即可

**`mise.toml` 是工具版本的唯一真相源。** 不留 `.nvmrc`（YAGNI — 本项目所有开发设备都装 mise）。`package.json` 的 `packageManager` 字段保留以兼容 corepack，跟 `mise.toml` 里的 pnpm 版本对齐即可。

---

## 三期推进计划

### 第一期 MVP（1-2 周）

**目标**：孩子能在 iPad 上做组词、造句练习，错题进错题本，错题可以重做。

后端：
- `services/api/src/db/schema.ts`：表 `words`, `exercises`, `attempts`, `wrong_answers`, `students`（多孩子预留）
- `services/api/src/seed/grade1.json`：一年级上下册生字（先手抄上册 ~300 字够 MVP）
- 路由（仅这几条就够）：
  - `GET /api/words?grade=1&unit=N`
  - `GET /api/exercises/next?studentId=X` — 抽题（70% 新题 + 30% 错题复习）
  - `POST /api/attempts` — 提交答题结果
  - `GET /api/wrong-answers?studentId=X`
- 题型（**纯模板生成，不用 AI**）：
  1. 看拼音写汉字（字 → 拼音作题面）
  2. 给字组词（从词库中抽该字的常见组词，做选择题）
  3. 选字填空（一句话挖一个字）
  4. 同音字辨析（从 `words` 找同音字做选择题）

前端（Expo）：
- `app/onboarding.tsx` **首次启动引导** — 必填孩子姓名、**年龄**、**当前年级**（一年级上/下…），保存到本地 + 后端 `students` 表；未填完不能进首页。后续在设置屏可改。
- `app/index.tsx` 首页 — 今日任务卡片（顶部展示孩子姓名 + 年级，提示当前学习内容范围）
- `app/practice.tsx` 练习屏 — 大字号、儿童友好色彩、答对动效；抽题范围由当前 `grade` 决定
- `app/wrong-book.tsx` 错题本
- `app/settings.tsx` 改孩子姓名/年龄/年级、后端地址
- `lib/api.ts` 封装 fetch + 简单重试
- 状态：**Zustand**（避开 Redux 的样板，对这个量级足够）

部署：
- `docker-compose.yml` 在 NAS 上 `docker compose up -d`，SQLite 挂卷到 NAS 共享目录
- 前端在 Mac 上 `pnpm --filter mobile start`，iPad Expo Go 扫码

### 第二期 导入能力（1-2 周）

- **Markdown / 文本导入**：后端 `POST /api/import/markdown`，解析约定格式（`# 第N课` → 单元，`- 字（pinyin）：词1, 词2` → 词条）
- **OCR**：iPad 端用 `expo-image-picker` 拍照 → 上传到后端 → 后端调用 OCR
  - 选项 A（推荐）：调用云 OCR API（百度/腾讯/Google Vision），中文准确率高，按量付费便宜
  - 选项 B：NAS 上跑 PaddleOCR Docker，但绿联 3B75 是 Intel N100，跑得动但慢
- **手动录入**：`app/library/add.tsx` 增删改字/词/课文

### 第三期 AI 举一反三（1 周 + 模型调试）

- 后端加 LLM adapter：`services/api/src/llm/index.ts` 暴露 `generateSimilar(wrongAnswer): Promise<Exercise[]>`
- 实现至少两个 provider（Claude / DeepSeek 或 OpenAI），通过环境变量切换 — 选哪家这期再定，**接口先稳**
- 触发：错题本里点「举一反三」按钮才调用，避免按次数烧钱
- 缓存：相同错题 24h 内复用上次生成的题，降本

---

## 关键设计决定（防止后期返工）

1. **字 vs 词 vs 句**三层数据模型从 day 1 就分清，错题指向「字」级别才能在二期、三期复用同一套数据结构
2. **Exercise 用 discriminated union**（type: 'pinyin-to-char' | 'word-formation' | ...）而不是一张大表加字段 — TS 类型守卫直接派上用场
3. **studentId 从 day 1 就存**，即使现在只有一个孩子。等老二上学不用迁库
4. **`students` 表至少含 `id, name, age, grade, term`**（term = 上/下学期）。`grade` 不是装饰字段 — 抽题、错题复习、AI 提示词模板都要按它过滤；以后升年级只改这一处
4. **后端地址前端可配置**（设置屏幕里填 NAS 局域网 IP），别硬编码

---

## 验证 (Verification)

每一期结束都要能跑通这条链路：

**第一期完成的判定**：
1. NAS 上 `docker compose up -d` 起来，`curl http://<nas-ip>:3000/api/words?grade=1` 返回种子数据
2. Mac 上 `pnpm --filter mobile start`，**首次启动弹出引导页 → 填姓名/年龄/年级 → 保存后才进首页**；杀掉重启 App 不再要求重填
3. iOS Simulator 进入练习屏，能完整答完 10 题
4. 故意答错 3 题 → 错题本能看到这 3 题 → 重做能看到它们以更高频率出现
5. iPad Expo Go 扫码同样跑得通
6. 重启 NAS 容器后数据还在（SQLite 文件在挂载卷里）

**第二期完成的判定**：用一份 Markdown 文件导入第 5 课生字 → 在词库里能查到 → 进入练习能抽到这一课的题

**第三期完成的判定**：错题点「举一反三」→ 拿到 3 道结构合理、难度匹配的新题 → 完整答完 → 入库

测试策略：**MVP 阶段不写自动化测试，全部靠手测 + curl 烟雾验证**（家用工具，前期写测试不划算）。等到第二期出现 Markdown 解析、错题相似度匹配这类纯函数逻辑时，再针对**这些函数**补 Vitest 单测；UI 流程持续靠人工跑。

---

## 风险与待决项

- **AI 选型**未定 — 第三期开工前先做小样本对比（同一批一年级错题，看哪家生成质量好），再定
- **OCR 选型**未定 — 二期开工前花半天试两家云 OCR 的免费额度看效果
- **NAS 外网访问**：MVP 先只做局域网，等用得顺手再加 Tailscale；不要一开始就掉进网络配置的坑
- **iPad 触控体验**：手写笔输入汉字是大坑（识别率、笔顺判定），MVP **不做手写**，全部用拼音键盘 + 选择题，这点孩子家长要先达成共识
