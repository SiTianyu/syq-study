# AI 功能实施计划（豆包 / 火山方舟）

> 范围：phase 2（图片 → 字词 / 题目导入）+ phase 3（错题 → 举一反三）+ 未来扩展（作文点评、口算批改、整页作业 OCR + 批改一体化）。
>
> 整体方针见 `docs/PLAN.md`，本文是 AI 子系统的细化设计 + 实施 checklist。

---

## 1. 模型选型

经评估（K12 教育场景，家用工具量级），统一使用 **`doubao-seed-2-0-pro`** 一款模型 —— 这一代豆包 seed 系列把文本与视觉合到同一接入点,推理能力与原 `doubao-pro` 持平,同时原生吃图,不再需要按 pro / vision / lite 拆三个 endpoint。

### 1.1 单价（按输入长度阶梯，单位:元 / 百万 token）

| 输入长度区间 | 输入 | 缓存存储（每小时） | 缓存命中输入 | 输出 |
|---|---|---|---|---|
| **[0, 32k]** | 3.2 | 0.017 | 0.64 | 16.0 |
| (32k, 128k] | 4.8 | 0.017 | 0.96 | 24.0 |
| (128k, 256k] | 9.6 | 0.017 | 1.92 | 48.0 |

> 教育场景一次最多一份试卷或一页课本，绝大多数请求落在 **[0, 32k]** 这一档。系统提示词 + few-shot 也在 32k 内,不主动追求 128k/256k 上下文。

**缓存命中输入 = 输入的 1/5**:同一段 system prompt + few-shot 在 24h 内复用,基本只按缓存价计费。`extract` 与 `generateSimilar` 提示词都该走缓存路径(见 §3.3)。

### 1.2 路由策略

`doubao-seed-2-0-pro` 一打全场,按方法只做参数差异(temperature、是否带图):

```
extractFromImage()      → seed-2-0-pro + image_url（temperature 0）
generateSimilar()       → seed-2-0-pro + few-shot（temperature 0.5）
gradeMath()             → seed-2-0-pro + image_url（看孩子写的过程）
gradeEssay()            → seed-2-0-pro（纯文本,长上下文也走 [0, 32k] 档）
normalizePinyin()       → seed-2-0-pro（轻量批量,缓存命中后近乎免费）
```

> 之前规划的 `doubao-lite` 退役 —— seed-2-0-pro 缓存命中价 0.64 元/M tokens 已经接近 lite 档,继续维护两个 endpoint 不划算。

---

## 2. API 接入

### 2.1 端点 & 协议

火山方舟兼容 OpenAI Chat Completions 协议:

- Base URL: `https://ark.cn-beijing.volces.com/api/v3`
- Endpoint: `POST /chat/completions`
- Auth: `Authorization: Bearer $ARK_API_KEY`
- 模型 ID 走两种之一:控制台里申请的 **endpoint id**(`ep-20260xxx-xxxx`),或火山方舟 2.0 起支持的 **直发模型名**(`doubao-seed-2-0-pro-<日期版本>`)。家用项目推荐直发模型名,免去申请接入点的步骤。`.env` 里存这个字符串即可。

### 2.2 .env 配置

```bash
# services/api/.env（不 commit）
LLM_PROVIDER=doubao
ARK_API_KEY=xxxxxxxxxxxx
ARK_BASE_URL=https://ark.cn-beijing.volces.com/api/v3

# 单一模型 —— 直发模型名或 endpoint id 二选一
ARK_MODEL=doubao-seed-2-0-pro-<日期版本>
# 或: ARK_MODEL=ep-2026xxxx-xxxx
```

`services/api/.env.example` 列出这些变量,值留空。

### 2.3 curl 烟雾测试(开工首日跑通这两条再写代码)

**测试 1 —— 纯文本**

```bash
curl https://ark.cn-beijing.volces.com/api/v3/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ARK_API_KEY" \
  -d '{
    "model": "'$ARK_MODEL'",
    "messages": [
      {"role": "system", "content": "你是一年级语文老师,出题"},
      {"role": "user", "content": "用「春」字出 3 个组词练习题,JSON 数组返回"}
    ],
    "temperature": 0.3
  }' | jq
```

**测试 2 —— 图片识别(同一模型)**

```bash
# 把课本截图 base64 编码成 data URL
IMG_B64=$(base64 -i ./test-textbook-page.png)

curl https://ark.cn-beijing.volces.com/api/v3/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ARK_API_KEY" \
  -d '{
    "model": "'$ARK_MODEL'",
    "messages": [{
      "role": "user",
      "content": [
        {"type": "text", "text": "这是一年级语文课本一页,提取所有生字、拼音、词组,JSON 数组返回 [{char, pinyin, words}]"},
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,'$IMG_B64'"}}
      ]
    }]
  }' | jq
```

两条都能拿到合理结果,再开始写适配器。**别先写代码**。

---

## 3. 后端适配器设计

### 3.1 文件结构

```
services/api/src/llm/
├── index.ts              # LlmProvider 接口 + getProvider()
├── types.ts              # ExtractedWordList / ExtractedExercise 等 schema
├── cache.ts              # LRU + 24h TTL,key 由调用者算(如图片 sha256)
├── prompts/
│   ├── extract-word-list.ts
│   ├── generate-similar.ts
│   ├── grade-essay.ts          # phase 3.5
│   └── shared.ts               # few-shot 示例从 seed JSON 抽
└── providers/
    └── doubao.ts         # 唯一 provider,所有方法走同一个 doubao-seed-2-0-pro
```

### 3.2 接口定义

```ts
// services/api/src/llm/index.ts
export interface LlmProvider {
  /** 图片 → 结构化字词。Phase 2 主用。*/
  extractFromImage(input: ExtractFromImageInput): Promise<ExtractedWordList>;

  /** 错题 → 同类新题。Phase 3。*/
  generateSimilar(input: GenerateSimilarInput): Promise<Exercise[]>;

  /** 作文点评。Phase 3.5,留接口先,实现待定。*/
  gradeEssay?(input: GradeEssayInput): Promise<EssayFeedback>;

  /** 数学批改。Phase 3.5。*/
  gradeMath?(input: GradeMathInput): Promise<MathFeedback>;
}

export function getProvider(): LlmProvider {
  switch (config.LLM_PROVIDER) {
    case 'doubao':
    default:
      return new DoubaoProvider();
  }
}
```

### 3.3 豆包 provider 实现要点

```ts
// services/api/src/llm/providers/doubao.ts
class DoubaoProvider implements LlmProvider {
  private async chat(messages: Message[], opts?: { responseFormat?: 'json_object'; temperature?: number }) {
    // 单一 fetch 包装,model 固定走 config.ARK_MODEL,返回 message.content
    // 失败重试 3 次(指数退避),超时 60s
  }

  async extractFromImage({ image, mimeType, grade, term }) {
    const dataUrl = `data:${mimeType};base64,${image.toString('base64')}`;
    const sysPrompt = buildExtractWordListPrompt({ grade, term });
    const raw = await this.chat([
      { role: 'system', content: sysPrompt },
      { role: 'user', content: [
        { type: 'text', text: `请提取课本里的字词,以 JSON 数组返回` },
        { type: 'image_url', image_url: { url: dataUrl } },
      ]},
    ], { responseFormat: 'json_object', temperature: 0 });
    return ExtractedWordListSchema.parse(JSON.parse(raw));
  }

  async generateSimilar({ wrongAnswer, char, examples }) {
    const sysPrompt = buildGenerateSimilarPrompt({ char, examples });
    const raw = await this.chat([
      { role: 'system', content: sysPrompt },
      { role: 'user', content: `孩子做错的题:\n${formatWrongAnswer(wrongAnswer)}\n\n出 3 道同类型新题,JSON 数组返回` },
    ], { responseFormat: 'json_object', temperature: 0.5 });
    return GenerateSimilarSchema.parse(JSON.parse(raw)).exercises;
  }
}
```

要点:
- **`response_format: { type: 'json_object' }`** —— 豆包支持(OpenAI 兼容),让模型直接吐 JSON 不要 markdown 包裹
- **Zod 校验** —— 模型输出再可控也要校验,失败重试一次(`temperature: 0` 二次稳定输出),仍失败抛业务错让 UI 兜底
- **temperature**:`extract` 用 0(稳),`generate` 用 0.5(适度多样)
- **缓存 key**: extract 用 `sha256(image)`,generate 用 `sha256(${charId}|${exerciseTypePrefs})`,24h TTL,LRU 容量 500

### 3.4 提示词模板要点

`prompts/shared.ts` 拼装 few-shot:从 `services/api/src/seed/grade1-{first,second}.json` 按 (grade, term) 抽 5-8 条,转成模型期望的输出格式喂进去。模型对齐输出格式靠这个,不靠"请按 JSON 输出"那种乞求语。

每个提示词文件输出一个纯函数 `(input) => string`,**好测**:开工首日就给 `prompts/*.test.ts` 补 vitest,确保 prompt 拼装稳定。

---

## 4. 路由 & 业务集成

### 4.1 后端路由

| Endpoint | Method | 说明 | 模型 |
|---|---|---|---|
| `/api/llm/extract-from-image` | POST(multipart) | 图 → 拟入库字词列表(dryRun) | seed-2-0-pro |
| `/api/import/markdown` | POST(json) | Markdown 文本 → 拟入库字词列表 | (无 LLM,纯解析) |
| `/api/import/confirm` | POST(json) | 用户编辑确认后写库 | (无 LLM,upsert) |
| `/api/llm/generate-similar` | POST(json) | wrongAnswerId → 3 道新题 | seed-2-0-pro |
| `/api/llm/grade-essay` | POST(json) | phase 3.5 | seed-2-0-pro |
| `/api/llm/grade-math` | POST(multipart) | phase 3.5,图 + 题面 | seed-2-0-pro |

`@fastify/multipart` 装上,`bodyLimit: 10 * 1024 * 1024`。

### 4.2 速率限制

家用工具不太担心滥用,但保守起见加一层:

- `/api/llm/*` 用 `@fastify/rate-limit`,30 req / 分钟 / studentId
- 防止前端 bug 死循环烧钱

---

## 5. 成本估算

按 doubao-seed-2-0-pro **[0, 32k]** 档单价(输入 3.2、缓存命中 0.64、输出 16.0,元/百万 token)。系统提示词命中缓存时只算缓存价。

| 场景 | 单次调用 | 月调用量(估) | 月成本 |
|---|---|---|---|
| 图片导入 | ~1500 in + 500 out ≈ ¥0.013(冷),缓存命中后 ≈ ¥0.010 | 50 次(每周拍一两次课本) | ~¥0.6 |
| 举一反三 | ~2000 in + 1000 out ≈ ¥0.022(冷),缓存命中后 ≈ ¥0.018 | 100 次(每周 25 次错题点) | ~¥2.0 |
| 作文点评(phase 3.5) | ~3000 in + 2000 out ≈ ¥0.042 | 20 次 | ~¥0.85 |
| **小计** | | | **< ¥4 / 月** |

> 假设系统提示词 + few-shot 约 1200 token,24h 内复用算缓存命中价(0.64),所以"缓存命中后"那一列比冷启动便宜约 20%。

**预算上限**:在配置里加 `LLM_MONTHLY_BUDGET_CNY=20`,每次调用前累加 token 估算,超了拒绝调用并提示用户。简单但有效。

---

## 6. 实施顺序

按这个顺序走,每步独立可验证:

1. **D1 spike(本人手动)** —— 申请 ARK_API_KEY,确认 `doubao-seed-2-0-pro` 可直发(或申请一个 endpoint id);curl 跑两条测试(§2.3),确认中文识图准确 + JSON 输出可控
2. **D2 后端骨架** —— `@fastify/multipart` + bodyLimit + `services/api/src/llm/{index,types,cache}.ts` + `providers/doubao.ts` 的 `extractFromImage`
3. **D2-3 路由** —— `POST /api/llm/extract-from-image`,Postman / curl 上传测试图,返回结构化 JSON
4. **D3 提示词测试** —— `prompts/extract-word-list.ts` + vitest 单测;实测 5 张课本截图准确率 ≥ 80%(开工 day 1 spike 通过的话基本稳)
5. **D4-5 Markdown 导入 + upsert** —— `POST /api/import/{markdown,confirm}`,共用 upsert 逻辑;Pinyin 归一化纯函数 + vitest
6. **D5-6 跨端 ImagePicker 组件** —— `apps/mobile/components/ImagePicker.tsx`(web `<input>` + 拖拽 + 粘贴 / native `expo-image-picker`),客户端压缩到 1280px
7. **D6-8 Library import UI** —— `app/library/import.tsx`(图 + Markdown 两入口) + `app/library/preview.tsx`(字词编辑确认)
8. **D8 端到端验证** —— 拍课本一页 → LLM 解析 → 编辑确认 → 入库 → 练习能抽到。打 ✅
9. **D9-10 phase 3 接入** —— `generateSimilar` + `POST /api/llm/generate-similar` + 错题本"举一反三"按钮 + 24h 缓存

**phase 3.5 留作下迭代**:作文点评、口算批改、整页作业批改一体化。接口契约已经留位,接进去就是新增一个方法 + 提示词。

---

## 7. 风险

- **doubao-seed-2-0-pro 中文识图准确率不达标**(spike 不过) —— 切 Qwen-VL(阿里云百炼,接口几乎一样的 OpenAI 兼容)。**接口契约不变,只多一个 provider 文件**
- **直发模型名不可用 / endpoint id 找不到** —— 火山方舟控制台里"模型接入"页申请,审核分钟级。如果遇到拒绝,通常是实名认证没过
- **JSON 输出不稳** —— `response_format: json_object` + Zod 校验 + 失败重试一次(temperature 0),仍失败抛业务错由 UI 让用户改 / 重试
- **隐私** —— 孩子作业图发到字节,家长应当知情。phase 3.5 可以挂 NAS 本地 Qwen-VL 7B 兜底,二期不在 scope
- **预算失控** —— `LLM_MONTHLY_BUDGET_CNY` 软上限 + 速率限制双保险

---

## 8. 验证 checklist

### Phase 2(图片导入 + Markdown 导入)

- [ ] curl 测试 1 + 2 返回符合预期
- [ ] `pnpm --filter @syq/api test` 跑通 prompts 单测
- [ ] 上传一张课本截图到 `/api/llm/extract-from-image`,返回 JSON,Zod 校验通过
- [ ] 同一张图二次上传,日志看到 cache hit
- [ ] iPad Safari、Mac Chrome(粘贴)、iOS Simulator 三处都能成功上传图片
- [ ] 用户在 preview 屏修改一条字 → confirm → 进库后能在练习抽到
- [ ] 切换 `LLM_PROVIDER`(目前只有 doubao,但接口稳)不影响业务代码

### Phase 3(举一反三)

- [ ] 错题本一道题点"举一反三",30s 内返回 3 道新题,题型与原题一致
- [ ] 24h 内同一题再点,从缓存返回
- [ ] 月成本 < ¥10
