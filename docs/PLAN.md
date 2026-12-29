# 孩子语文学习工具 — 实施计划

## Context

孩子的一个学习工具，现在只支持语文，**目标三端：iPhone / iPad / Web 浏览器**。开发期在 Mac 的 iOS 模拟器 + 浏览器调试，真机用 iPhone/iPad Expo Go 预览。核心需求：

1. **学习资料库** — 存放孩子当前阶段的字、词、课文等素材
2. **错题本 + 举一反三** — 记录做错的题，能基于错题生成同类型新题
3. **组词、造句练习** — 一年级语文的核心练习类型
4. **可成长** — 一年级 → 二年级 → … 内容和难度能逐年扩展

技术栈与基础设施约束（已确认）：
- 前端：**Expo / React Native (TypeScript) + React Native Web**，一套代码同时输出 iOS（iPhone/iPad）和 Web。Mac 上 iOS Simulator + 浏览器调试，真机用 Expo Go 扫码
- 后端：跑在 **绿联私有云 DXP3800（Docker）**
- 数据：后端 SQLite + 一年级人教版上下册生字表种子数据
- 四期推进：**MVP（✅）→ 导入 + 多模态 LLM（✅）→ 作业检查 + 通用错题本（📋 待评审）→ 举一反三**

> 图片处理直接走多模态 LLM，**不引独立 OCR provider** —— 二期和三期共用同一个 `services/api/src/llm/` 适配层。理由见 §2.2 和「关键设计决定」#6。

---

## 总体架构


```
iPhone / iPad / 浏览器
   │ Expo (RN + RN-Web + TS)
   │ 屏幕: 首页 / 练习 / 错题本(wrong_records) / 字词导入 / 作业检查(待做) / 设置
   │ 本地缓存: AsyncStorage(原生) / localStorage(web) — Expo 自动适配
   ▼ HTTP (家庭局域网, 后续可加 Tailscale)
绿联 NAS (Docker)
   │ Node 22 + Fastify + TypeScript
   │ SQLite (单文件, 挂在 NAS 卷上, 自动备份)
   │ 种子: 一年级人教版上下册生字 + 词表 (~700字)
```

为什么这套：
- Expo 同时输出 iOS（iPhone/iPad）和 Web，不必维护两份代码；iOS 不碰 Xcode 项目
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
│       │   ├── db/          # SQLite (schema.sql, single source of truth)
│       │   └── seed/        # 一年级生字表 JSON
│       ├── Dockerfile
│       └── package.json
├── packages/
│   └── shared/              # 共享类型 (Word, Exercise, WrongRecord, Homework*, ...)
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
node = "22.13.1"
pnpm = "9.12.3"
```

优势：
- 一个文件管所有工具版本，进仓库自动切
- `mise install` 一键拉齐，多设备开发省事
- 跨语言通用，phase 3.5 如果在 NAS 跑本地 Qwen-VL 兜底（llama.cpp 或 Python），同一个 `mise.toml` 加一行即可

**`mise.toml` 是工具版本的唯一真相源。** `package.json` 的 `packageManager` 字段保留以兼容 corepack，跟 `mise.toml` 里的 pnpm 版本对齐即可。

### pnpm + Expo + better-sqlite3 三个坑（已踩过、写下来防复发）

1. **pnpm 必须 hoist**。仓库根 `.npmrc` 设 `node-linker=hoisted`，原因是 Expo / Metro 用直接 `require()` 解析依赖，pnpm 默认的符号链接结构会让 `@babel/runtime`、`@react-native/...` 一类 transitive dep 找不到。这是 Expo 官方对 pnpm monorepo 的推荐配置。**不要换回 isolated**。
2. **Web 必须显式声明三颗 dep**：`apps/mobile/package.json` 里 `react-dom`、`react-native-web`、`@expo/metro-runtime` 都是直接依赖。前两个是 RN-Web 的渲染目标，最后一个是 Expo Router 在 web 平台的入口。少一颗 web bundle 就报 `Unable to resolve`。
3. **`better-sqlite3` 是原生模块、按 Node ABI 绑定**。开发机 Node 大版本（18→20）切换后必须重编：`rm -rf node_modules/better-sqlite3/build && npm --prefix node_modules/better-sqlite3 run build-release`。**不要用 `pnpm rebuild`** —— 它会下回旧版本 prebuild 二进制，问题依旧。

### Expo CLI 离线启动（境内网络）

`apps/mobile/package.json` 的 `start / ios / web` 脚本默认带 `EXPO_OFFLINE=1`，跳过 Expo CLI 启动时调 `api.expo.dev` 的依赖版本校验 —— 那个域名国内常被拦，会卡在 `TypeError: fetch failed`。需要装新 Expo 模块或看版本提示时用 `start:online` 脚本，或临时开 VPN。

---

## 分期推进计划

### 第一期 MVP（1-2 周）—— ✅ 已完成（2026-05）

**目标**：孩子能在 iPhone / iPad / 浏览器三端做组词、造句练习，错题进错题本，错题可以重做（同一 `studentId`，不同设备共享后端数据）。

#### 实际落地状态

**后端**（`services/api`）：
- `src/db/schema.sql`：`students / chars / words / word_chars / sentences / attempts / wrong_answers` 七张表（**第三期实施后**：删 `wrong_answers`，增 `homework_*` + `wrong_records`，共 9 张业务表）
- `src/seed/`：**`grade1-first.json`（43 字）+ `grade1-second.json`（78 字）**，一年级上下册都齐了，词共 252
- 路由（已实现）：
  - `GET/POST/PATCH /api/students[/:id]`
  - `GET /api/chars`、`GET /api/words`
  - `GET /api/exercises/next?studentId=X[&type=...]` — 70% 新题 + 30% 错题复习；`type` 强制题型（调试 / 专项练习用）
  - `POST /api/attempts`、`GET /api/wrong-answers`（第三期起改为 `GET /api/wrong-records`，并 DROP `wrong_answers`）
- 题型（4 种均已实现，纯模板生成无 AI）：看拼音选字、组词（**多选**）、选字填空、同音字辨析
- **静态托管**：`@fastify/static` + SPA fallback，可选挂 `WEB_DIR=/app/web` 提供 web 同源部署，不挂时不启用

**前端**（`apps/mobile`）：
- 屏幕：`onboarding / index / practice / wrong-book / settings`
- `app/practice.tsx` 组词题走多选（橙边浅黄底 = 已选,绿 = 对,红 = 错,绿虚线 = 漏选）
- `lib/api.ts` 支持 `?type=` 强制题型；`lib/storage.ts` 在 web 环境没存过 apiUrl 时自动用 `window.location.origin`，**同源部署零配置**
- 状态：Zustand
- Web 三端居中：practice container 加 `maxWidth: 720 + alignSelf: 'center'`，宽屏不再左对齐拉满

**部署**（NAS：绿联 DXP3800）：
- 仓库 `Dockerfile` 多阶段：`apk add python3 make g++` 给 better-sqlite3、`npm install -g pnpm`（不走 corepack 因签名校验调 npmjs.org hardcoded URL）、`tsc --build --force` 出 `.d.ts`
- buildx container driver 配 `.buildkitd.toml`（指向 daocloud / 1panel / 1ms 等 mirror）跨编 amd64
- NAS dockerd 配置在 `/tmp/dockerd/daemon.json`（不是 `/etc/docker/daemon.json`，UGOS 特有）；UGOS 不带 compose 插件，用 `docker run` 部署
- Web 包：`expo export -p web` → rsync 到 NAS volume → `docker restart` 让 Fastify 重读，30 秒可热更前端
- 详细见 `docs/nas-deployment.md`

#### 验证完成情况

✅ 全部跑通(2026-05):
- 本地 split dev(API 3000 + Expo 8081)能完整答题
- iOS Simulator + Expo Web 两端布局都正常,组词题多选交互对
- 错题本能看到错题,重做权重 30% 已生效
- NAS 上 `docker run` 起来,curl `http://<NAS_IP>:3000/health` + `/api/exercises/next?...` 都返回正确
- chrome-devtools MCP 直接打 NAS web 页面,自动同源调 API,零配置
- NAS SQLite 挂卷在 `/mnt/dm-0/docker/syq-study/data/`,容器删了再起数据还在

### 第二期 导入能力 + 图片处理（2-3 周）—— ✅ 已完成（2026-05）

**核心动机**：MVP 的字词来自手抄 seed JSON，加新内容不可持续。第二期把数据来源从「手抄 → 工具录入」打通；**字词导入**与**作业批改**是不同能力（后者见第三期）。

#### 实际落地状态（摘要）

- 后端：`/api/import/*`、`/api/llm/extract-from-image`、豆包 `extractFromImage`、LRU 缓存、vitest（拼音/Markdown/prompt）
- 前端：`app/library/{import,preview,add}`、`ImagePicker`（含 Web HEIC）、客户端压缩
- 详见 §2.1–2.3；与作业检查无关的「拍作业判对错」不在本期

> **重点：Web 端必须是图片处理一等公民**。三端都是用户场景:孩子在 iPad 上拍一道题、家长在 Mac 浏览器上扔一张课本截图，都要能进入同一套后端处理流程。

#### 2.1 Markdown / 文本导入

- 后端 `POST /api/import/markdown` —— 接受文本，解析约定格式：
  ```
  # 一年级 下册 第5课
  - 字 chī（吃）：吃饭, 好吃, 吃水
  - 字 jǐng（井）：水井, 井水, 井口
  ```
- 前端 `app/library/import.tsx` —— 大文本框 + 预览区，提交前显示要新增/合并的字词，二次确认才落库
- 重复检测：相同 `(char, grade, term)` upsert，词重复跳过
- 风险：拼音格式（声调字符 vs 数字 vs 不带声调）要在解析层归一化 —— 写纯函数好测，后面 vitest 第一波就补这里

#### 2.2 图片处理：拍照 / 截图 / 上传 → 多模态 LLM → 入库

> **AI 子系统的细化设计、模型选型、提示词、curl 测试、成本估算见 [`docs/ai-plan.md`](./ai-plan.md)。本节只列 phase 2 集成相关的高层契约。**

**不引独立 OCR**。多模态 LLM 一步吐结构化字词 JSON：图片进、`{char, pinyin, words[]}` 数组出，不需要先 OCR 出文本再写解析器。三期反正要接 LLM，提前一期接，**一个 provider 适配层覆盖两期需求**。

**首选 Provider：豆包 / 火山方舟（ByteDance Volc Engine Ark）**

理由：
- **中文母语模型**，课本截图、手写体识别准确率显著优于 Claude / GPT
- **API 在国内**（`ark.cn-beijing.volces.com`），NAS 调用低延迟，不用配代理
- **OpenAI 兼容**的 Chat Completions 协议，适配器代码极简（≈ 50 行）
- **按 token 计费便宜**，doubao-1.5-vision-pro 输入约 ¥0.003/k tokens，1 张图（含 prompt）≈ ¥0.005，家用月成本 < ¥1
- 失败兜底：保留接口契约。**Qwen-VL（阿里云百炼）已落地**为备用 provider（`LLM_PROVIDER=qwen`，公司网络拦截火山方舟时切换）；DeepSeek-VL / Claude 等同理，全是 OpenAI 兼容或 Anthropic 协议，只多一个 provider 文件

**单一 LLM provider 适配层** —— `services/api/src/llm/index.ts`：

```ts
export interface LlmProvider {
  // Phase 2: 图片 → 结构化字词
  extractFromImage(input: {
    image: Buffer;
    mimeType: string;
    schema: 'word-list' | 'exercise-from-photo';
    grade: number;
    term: 'first' | 'second';
  }): Promise<ExtractedWordList | ExtractedExercise>;

  // 第四期：错题 → 同类新题，已实现，作为诊断 Agent 工具 generate_variants 使用
  generateSimilar(input: {
    wrongRecord: WrongRecord;
    char?: Char;
    examples: Exercise[];
  }): Promise<Exercise[]>;
}
```

实现：
- `services/api/src/llm/providers/doubao.ts` —— 默认/主力，调 `https://ark.cn-beijing.volces.com/api/v3/chat/completions`，模型 `doubao-seed-2-0-pro`，auth 用 `ARK_API_KEY`，request body 走 OpenAI 风格的 `messages` + `image_url` (base64 data URL)
- `services/api/src/llm/providers/qwen.ts` —— ✅ 已落地的**备用 provider**（阿里云百炼 / DashScope，OpenAI 兼容），`LLM_PROVIDER=qwen` 切换。动因：**公司网络拦截火山方舟**（实测 `ark.cn-beijing.volces.com` 无法连接），Qwen 端点可达。两个 provider 共用 `providers/openai-compat.ts` 的 `chatCompletion()`（重试/超时/abort）。接口契约不变，业务代码零改动
- Few-shot 示例从 `services/api/src/seed/grade1-{first,second}.json` 抽 5-8 条字词喂进 system prompt 让模型对齐输出格式

**`.env` 必需变量**（NAS `.env`，**不 commit**）：
```
# 二选一：doubao（默认，家用）| qwen（公司网络备用）
LLM_PROVIDER=doubao

# doubao — 火山方舟
ARK_API_KEY=xxxxxxxx           # 火山方舟控制台拿
ARK_MODEL=doubao-seed-2-0-pro
ARK_BASE_URL=https://ark.cn-beijing.volces.com/api/v3

# qwen — 阿里云百炼 / DashScope
DASHSCOPE_API_KEY=xxxxxxxx     # 百炼控制台拿
QWEN_MODEL=qwen3-vl-plus
QWEN_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
```

`services/api/.env.example` 列出这些变量,值留空。

**输入端三种姿势，后端统一处理**：

| 端 | 输入方式 | 上传字段 |
|---|---|---|
| iOS（iPhone / iPad） | `expo-image-picker` 调相机或相册 | `multipart/form-data` |
| **Web 浏览器** | `<input type="file" accept="image/*" capture="environment">`（移动浏览器自动调相机；桌面浏览器走文件选择 + 支持拖拽） | 同上 |
| Web 高级 | 直接 `Cmd/Ctrl+V` 粘贴截图（监听 `paste` 事件读 `clipboardData.items`） | 同上 |

**后端路由**：

- `POST /api/llm/extract-from-image` —— multipart 上传图，body 含 `grade/term/schema`；调 LLM 适配层；返回拟入库字词列表（**dryRun**，不直接写库）
- `POST /api/import/confirm` —— 用户在 UI 编辑确认后，把字词列表写库（与 §2.1 Markdown 导入共用 upsert 逻辑）
- `POST /api/import/markdown` —— §2.1 Markdown 导入
- `POST /api/llm/generate-similar` —— Phase 3 留位

`/api/llm/*` 加 LRU 缓存（图片 SHA256 → 24h 内复用结果），同图重传不烧 token。

**后端配套**：
- 装 `@fastify/multipart`
- `bodyLimit` 提到 ~10MB（实际客户端会先压到 ~300KB，10MB 是松弛上限）
- API key 走 NAS 上 `.env`，**不 commit**；`.env.example` 列必需变量

**前端跨端图片获取** —— `apps/mobile/components/ImagePicker.tsx`：

- `Platform.OS === 'web'` → `<input type="file">` + 拖拽（`onDrop`）+ 粘贴（监听 `paste`）
- 否则 → `expo-image-picker`（相册）+ `expo-camera`（拍照）

上传前**客户端压缩**到 1280px 长边、JPEG 质量 0.85：
- Web: `<canvas>` resize → `toBlob`
- Native: `expo-image-manipulator`

省流量、省 LLM token、省钱。

**新增屏**：
- `app/library/import.tsx` —— 上半图片上传区（picker / 拖拽 / 粘贴），下半 Markdown 文本框；两条入口都进**同一个**「预览 → 编辑 → 确认入库」流程
- `app/library/preview.tsx` —— 字词列表编辑界面。**LLM 出错率 5-10%，UI 必须能改**；字段：`char/pinyin/grade/term/words[]`，可勾选丢弃个别条目

**手动录入兜底**：`app/library/add.tsx` 增删改字/词/课文，LLM 完全识别不出时人工补刀。

#### 2.3 验证完成判定

- 拷一段 Markdown（5-10 个新字）→ Web 端粘进 import 文本框 → 预览正确 → 入库 → 进入练习能抽到这些字
- 拍课本一页（或在 Mac 上截图 + Cmd+V 粘贴到 Web 端）→ LLM 解析 → 用户在 preview 编辑确认 → 入库
- iOS 上同样的拍照流程也能跑通
- LLM provider 切换：默认 `LLM_PROVIDER=doubao`，`LLM_PROVIDER=qwen` 切到阿里云百炼（已落地，公司网络备用）；接口契约稳，未来加 `claude` 等只新增 provider 文件，业务代码零改动
- 同一张图二次上传 → 日志看到 cache hit，无 LLM API 调用

### 第三期 作业检查 + 通用错题本（约 1–1.5 周）—— 📋 待评审，未开工

> 第二期（导入 + 字词识别）代码已落地；本期为**独立新能力**，评审通过后再实施。  
> **完整设计（表结构、API、LLM、前端屏、验收）**：[docs/homework-check-plan.md](./homework-check-plan.md)（**草案，请先 review**）。

#### 归纳（路线图级）

**要解决什么**

- 现有能力只能「拍图提字词入库」，**不能**帮孩子判作业对错。
- 错题本目前只关联 `char_id`（字级），且主要来自 App 内四种练习；**作业里的填空、听写、造句等无法沉淀为可复习的错题**。

**产品行为（一期语文）**

1. 家长拍/传**已完成的一页作业**（复用二期 `ImagePicker`、压缩、Web HEIC 转换）。
2. 豆包视觉 **`gradeHomework`**：逐题输出题干、孩子答案、参考答案、对错、可选题目位置（`bbox`）。
3. **确认页**：原图叠 **✓ / ✗**（有 `bbox` 时）+ **可编辑列表**（以列表为准，AI 判错可改）。
4. 家长点 **「确认并加入错题本」** 后，才把**判错**的题写入数据库；**禁止一键全自动入库**。
5. 新表 **`wrong_records`** 统一承载练习错题（`source=practice`）与作业错题（`source=homework`），含 `question_type`、`title`、可选 `char_id`；**`wrong_answers` 表 DROP，不迁移旧数据**。
6. **`subject`** 字段默认 `chinese`，表结构预留数学等科目（后续只扩 prompt/枚举）。

**技术要点（对齐 [CLAUDE.md](../CLAUDE.md)）**

- LLM 只走后端 `LlmProvider`，API key 不进 App；类型进 `packages/shared`。
- 与二期 `extract-from-image`（字词导入）**路由分离**，缓存 key 分离。
- V1 **不在 NAS 存作业原图**（叠图用客户端本地图）；第四期「诊断 Agent」本期不接。

**本期不做**

- 作文点评、口算专用批改、NAS 原图归档、错题自动生成同类练习。

#### 验收概要

- 拍一页语文作业 → 看图标注 + 改一条错判 → 确认 → 错题本可见且带题型/来源。
- 练习新做错题写入 `wrong_records`，`GET /api/exercises/next` 的 30% 错题复习权重不回归；`/api/wrong-answers` 移除。
- 未确认前关闭页面，错题本不新增作业错题。

---

### 第三·五期 题库录题（拍照 + 文字/图片入库）—— ✅ 已实现

> 「举一反三」的素材底座：把**手动拍下的题目**录入题库，供第四期取材。详见 [`question-bank-capture-plan.md`](./question-bank-capture-plan.md)。

- 同一张 `wrong_records` 表，新增 `source='manual'`；**独立「题库」页**只看手动题，错题本收窄为 `practice`+`homework`
- 图片**落盘持久化**（新 `images` 表 + `GET /api/images/:id`），区别于三期作业图「不存」
- 拍照后 LLM 预填（新 `extractQuestions`，复用 provider 接口），可编辑/手动/纯图片
- **破坏性**：改 `source` CHECK + 加列需 `reset --seed`（无迁移约定）

---

### 第四期 学习诊断 Agent（取代原「举一反三」）—— ✅ 已实现

详见 [`learning-diagnosis-plan.md`](./learning-diagnosis-plan.md)。错题 → LLM 工具调用循环诊断（知识点 + 错误类型）→ 必要时家长口头追问 → 生成变式题验证；掌握度由程序根据 append-only 评估记录计算。

- `generateSimilar` 现已实现，作为诊断 Agent 的 `generate_variants` 工具使用（`POST /api/llm/generate-similar` 为无状态版）。
- 同时新增数学学科（Phase A）、知识点与掌握度（Phase B）、评测脚本（Phase D）。
- 真机 / NAS / 真模型验证待做。

---

### 英语板块 · 单词消消乐 —— ✅ 已实现（真机 / NAS 验证待做）

练习 → 英语：游戏（单词消消乐）、错词复习、单词库。由单文件 HTML 游戏移植为 RN，朗读用 `expo-speech`（本地 TTS），不再请求第三方 CDN / TTS。

- **数据**：新表 `english_words`（仅新增，无需 reset）；`applySchema` 每次启动用 `INSERT OR IGNORE` 灌入 `seed/english-words.json` 的 8 个词，不覆盖家长改过的词。
- **错词**：写入 `wrong_records`，`subject='english'`、`source='practice'`、`question_type='word-match'`、`char_id=NULL`；同一词未解决时去重，错一次 +1，之后一轮内首次就配对正确则 -1 / 归零。同一轮内先错后对不算复习。英↔中配错记在英文词上；同语言互点只计失败，不入库。
- **类型**：`Subject` 仍是 `chinese | math`（驱动 LLM 提示词、知识点、诊断）；新增 `WrongRecordSubject = Subject | 'english'` 仅用于 `WrongRecord.subject`。诊断 / 举一反三相关路由用 `toDiagnosableRecord` 拒绝英语记录（400）。
- **不做评估 / 掌握度**：`knowledge_points` 与 `assessment_records` 的 CHECK 只允许 `chinese|math`，放宽需要破坏性 reset，留作后续。错题本英语 tab 不显示「诊断」。
- **接口**：`GET /api/english/words?mode=all|review`、`GET /api/english/words/all`、`POST /api/english/words`（重复 409）、`POST /api/english/results`（一轮结束时一次性提交）。

---

### 数学思维题 · 打印练习卷 —— ✅ 已实现（iPad 打印 / 真实模型验证待做）

家长选年级（仅二、三年级）和 1–6 个主题 → 生成 6 题练习卷（基础 / 提高 / 挑战各 2 题，按主题轮流分配，不选难度） → A4 打印（题目卷、答案卷分开）→ 孩子纸上做 → 家长逐题标注。

- **出题**：所有题型都由 LLM 出题，一张卷一次调用；程序检查（算式与答案、重复、数字上限二年级 100 / 三年级 200，周期和间隔题 1000），缺的题最多补调一次（每张卷最多 2 次调用、4 个 HTTP 请求）。不缓存，家长核对后才能打印。
- **兜底**：LLM 未配置、请求失败或可用题不够时，用原有程序模板补齐（无需核对），并在练习卷页面说明原因；「推理」没有模板，只能少出。「换一题」调用一次 LLM，失败同样回落模板。
- **省钱**：关闭深度思考，限制输出长度；可用 `ARK_TEXT_MODEL` / `QWEN_TEXT_MODEL` 单独指定更便宜的文本模型。
- **级别标注**：练习卷页面逐题显示级别；题库「数学 → 思维题」列出已出的题（主题 · 级别 + 答案，未核对的不列）。打印给孩子的题目卷不标级别。
- **主题**：三年级「和差/和倍」拆为和差、和倍、差倍三个主题（和差沿用原 id）。
- **标注**：做对 / 提示后会（半分）/ 做错 / 不会，写 `assessment_records`；后两种进错题本。已标注的题不可改。
- **数据**：新增 `math_worksheets`、`math_worksheet_items`，无需 reset。
- **不做**：在线答题、一年级和四至六年级、几何配图、拍照批改练习卷。

---

## 关键设计决定（防止后期返工）

1. **字 vs 词 vs 句**三层数据模型从 day 1 就分清；练习错题仍可关联 `char_id`，**作业检查**用更宽的 `wrong_records`（按题 + 题型，字可选）——见 [`homework-check-plan.md`](./homework-check-plan.md)
2. **Exercise 用 discriminated union**（type: 'pinyin-to-char' | 'word-formation' | ...）而不是一张大表加字段 — TS 类型守卫直接派上用场
3. **studentId 从 day 1 就存**，即使现在只有一个孩子。等老二上学不用迁库
4. **`students` 表至少含 `id, name, age, grade, term`**（term = 上/下学期）。`grade` 不是装饰字段 — 抽题、错题复习、AI 提示词模板都要按它过滤；以后升年级只改这一处
5. **后端地址前端可配置**（设置屏幕里填 NAS 局域网 IP），别硬编码
6. **多模态 LLM 是图片 + 文本的统一入口**。字词导入（二期）、作业批改（三期）、举一反三（四期）共享 `services/api/src/llm/`，env var 切 provider，LRU 缓存分 key。**不引入独立 OCR**。API key 不进 App、可换厂商、可加缓存
7. **错题本唯一真相表是 `wrong_records`**。`wrong_answers` **DROP、不迁数据**；练习与作业错题统一读写，见 [`homework-check-plan.md`](./homework-check-plan.md)

---

## 验证 (Verification)

各期完成判定见相应小节：

- **第一期** ✅ 已完成 — 检查列表见上方「实际落地状态」与「验证完成情况」
- **第二期** ✅ — 见 §2.3
- **第三期（作业检查）** — 见 [`homework-check-plan.md`](./homework-check-plan.md) §10（评审通过后再实施）；含 DROP `wrong_answers`、仅 `wrong_records`
- **第三·五期（题库录题）** — 见 [`question-bank-capture-plan.md`](./question-bank-capture-plan.md) §7：拍照 → LLM 预填 → 入库 → 题库列表显示缩略图 → 重启后图片仍在
- **第四期（学习诊断）** — 见 [`learning-diagnosis-plan.md`](./learning-diagnosis-plan.md) 验证清单：错题点「诊断」→ 得到知识点 + 错误类型 → 变式题答完 → 画像页掌握度更新

测试策略：MVP 已确认**不写自动化测试**，全部手测 + curl 烟雾验证。第二期碰到的纯函数（Markdown 解析、拼音归一化、LLM 输出 schema 校验、错题相似度）开始补 Vitest 单测；UI 流程持续人工跑。

---

## 风险与待决项

- **LLM provider 选定豆包/方舟**（`doubao-seed-2-0-pro`）。中文母语 + API 在国内 + 价格便宜 + OpenAI 兼容协议。开工首日 spike：用 5 张一年级课本截图跑一遍，看字词识别准确率是否 ≥ 80%。**已落地 Qwen 备用 provider**（`LLM_PROVIDER=qwen`，阿里云百炼 `qwen3-vl-plus`）—— 公司网络拦截火山方舟时切换，接口契约不变，只多一个 provider 文件
- **LLM 输出准确率边界**：低质量手机拍照（光线差、倾斜、阴影）会丢字 / 错字。`app/library/preview.tsx` UI 必须让用户在入库前能逐条改 / 删。**不做"一键导入"**
- **孩子作业图发到 LLM 厂商的隐私权衡** — 家长应知情；**作业检查**同样上传作业图，设置页宜有一句说明。NAS 本地 Qwen-VL 兜底仍属后续，不在作业检查 v1
- **图片处理跨端** — iOS 走 `expo-image-picker`，Web 走 `<input type="file">` + 拖拽 + 粘贴；统一抽到 `apps/mobile/components/ImagePicker.tsx`，避免业务屏 if/else 平台判断
- **NAS 外网访问**：MVP 先只做局域网，等用得顺手再加 Tailscale；不要一开始就掉进网络配置的坑
- **iPad 触控体验**：手写笔输入汉字是大坑（识别率、笔顺判定），MVP **不做手写**，全部用拼音键盘 + 选择题，这点孩子家长要先达成共识
- **三端布局**：用 RN 的 Flex + 百分比/`Dimensions` 适配 iPhone（窄竖屏）/ iPad（宽屏）/ 浏览器（任意宽度），尽量避免硬编码像素；MVP 不做 PWA / 离线 web，先保证浏览器能用即可
