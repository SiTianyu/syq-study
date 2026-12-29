# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

**Phase 1 (MVP)** ✅ shipped. Practice loop, wrong-answer book, NAS deploy all verified end-to-end (iOS Simulator + Expo Web + NAS web). Seed covers 一年级上下册 ~700 字 / 252 词.

**Phase 2 (Import + 多模态 LLM)** ✅ shipped (2026-05):
- Backend: `POST /api/import/markdown`, `POST /api/import/confirm`, `POST /api/llm/extract-from-image`; LRU+TTL cache; `extractFromImage` live; `generateSimilar` was a stub here; implemented in phase C as a diagnosis tool.
- Frontend: `app/library/{import,preview,add}.tsx` + `ImagePicker` (web drag/paste/HEIC + native picker) + client JPEG compression.
- Provider: 豆包 `doubao-seed-2-0-pro` (`LLM_PROVIDER=doubao`) + Qwen `qwen3-vl-plus` (`LLM_PROVIDER=qwen`, 阿里云百炼/DashScope, 公司网络拦截火山方舟时的备用; Qwen3-VL 最新代旗舰). Both share `providers/openai-compat.ts`. Deferred: word-level pinyin `''` stub; `LLM_MONTHLY_BUDGET_CNY`; per-`studentId` rate limit.

**Phase 3 (Homework check + universal wrong book)** ✅ **implemented** (2026-05-25); device/NAS verification still pending — [`docs/homework-check-plan.md`](docs/homework-check-plan.md) (APPROVED). Summary: [`docs/PLAN.md`](docs/PLAN.md) §第三期.
- Backend: `homework_reviews` / `homework_review_items` / `wrong_records` (all in `schema.sql`; no `wrong_answers` table, no migration step); `gradeHomework` + `/api/homework-reviews/*`; `GET /api/wrong-records`.
- Frontend: `app/homework/{check,review/[id]}.tsx`, `HomeworkImageOverlay`, updated wrong-book + home card.
- Practice attempts write `wrong_records` (`source=practice`).

**Phase 3.5 (题库录题 / question-bank capture)** ✅ **implemented, uncommitted on `main`** — the plan [`docs/question-bank-capture-plan.md`](docs/question-bank-capture-plan.md) still carries a `待批准 (PENDING)` header; the code is ahead of the doc, so trust the tree, not the header. Summary: [`docs/PLAN.md`](docs/PLAN.md) §第三·五期. Photograph a question → LLM pre-fills text → record into a 题库 (material base for phase-4 举一反三).
- Backend: `POST /api/questions/extract` (LLM pre-fill, **does not** persist the image), `POST /api/questions` (persists image + one `wrong_records` row per question, `source='manual'`), `GET /api/questions`, `GET /api/images/:id`.
- **First feature to persist images.** `images` table (sha256 / mime / byte_size) + on-disk bytes via `src/images/store.ts`, **deduplicated by sha256**. Directory = `IMAGE_DIR`, defaulting to `<dirname(DATABASE_PATH)>/images` so it lands on the same NAS volume as the db.
- `wrong_records` gained `image_id`; `source` CHECK widened to `manual`. Wrong-book calls `GET /api/wrong-records?source=practice,homework`; the separate 题库 page reads `/api/questions`.
- Frontend: `app/question-bank/{index,capture,preview}.tsx`, `store/question-capture.ts`, home card entry.
- `extractQuestions` added to `LlmProvider` (both providers). Schema change was destructive (CHECK constraint) → required `pnpm --filter @syq/api reset --seed`.
- Device/NAS verification still pending (same as phase 3) — checklist in the plan doc §7.

**Phases A–D (学习诊断)** ✅ **implemented (2026-12)**; device/NAS/real-model verification pending — plan and checklist in [`docs/learning-diagnosis-plan.md`](docs/learning-diagnosis-plan.md). A: math subject; B: knowledge points + append-only assessments + program-computed mastery + profile screen; C: tool-calling diagnosis agent (`services/api/src/agent`) + diagnosis screens; D: `pnpm --filter @syq/api eval:diagnosis` (20 hand-labelled cases, `--dry` for plumbing). Replaces the old 举一反三 phase 4; `generateSimilar` is now the `generate_variants` tool. Mastery counts one row per wrong record+prompt (parent > llm > rule), so a diagnosis supersedes the capture-time row. Phase-3.5 manual questions may have a null `charId`.

**英语板块 · 单词消消乐** ✅ **implemented (2026-12)**, uncommitted; device/NAS verification pending — summary in [`docs/PLAN.md`](docs/PLAN.md) §英语板块. Additive only (no reset): `english_words` table, seeded on every start via `INSERT OR IGNORE` (`db/english-words.ts`). Misses go to `wrong_records` with `subject='english'`. `Subject` stays `chinese|math`; `WrongRecord.subject` is `WrongRecordSubject` (adds `english`), so diagnosis/LLM code takes `DiagnosableWrongRecord` via `toDiagnosableRecord` (null for English). No assessments/mastery for English (CHECKs would need a destructive reset). Round logic in `apps/mobile/lib/word-match.ts`.

**数学思维题 · 打印练习卷** ✅ **implemented (2026-12)**, uncommitted; iPad printing and real-model quality pending — summary in [`docs/PLAN.md`](docs/PLAN.md) §数学思维题. Parent picks 1–6 grade 2/3 topics (topic = knowledge point) → worksheet of exactly 6 questions, 2 each of 基础/提高/挑战 (difficulty 1/2/3, slots dealt to topics round-robin; no difficulty selector) → print → parent marks 做对/提示后会/做错/不会. All topics are LLM-written: one call per sheet (`generateThinkingQuestions` takes every slot), program checks (equation, duplicates, number bound 100/200 by grade, 1000 for 周期/间隔), then at most one follow-up for the missing slots — max 2 calls / 4 HTTP requests per sheet; 「换一题」 is 1 call / 2 requests. LLM items need parent approval before they can be printed or marked. The templates (`services/api/src/math/topics/`) are only the fallback (`origin='template'`, no review, reported as `templateFallback`); 「推理」 has none, so it just comes up short. Optional `ARK_TEXT_MODEL` / `QWEN_TEXT_MODEL` pick a cheaper model for this text-only call; thinking is turned off for it. Additive tables `math_worksheets` / `math_worksheet_items` (no reset). Marks write assessments against the item's own knowledge point; misses also go to `wrong_records` (`source=practice`, `subject=math`). Diagnosis candidates follow the grade of the record's rule assessment (`candidatesForWrongRecord`), not only the student's grade. Print HTML is server-rendered (`math/worksheet-html.ts`) and carries no level labels. The 题库 page's math 「思维题」 tab lists generated items with 主题 · 级别 and answer (`GET /api/math/items`, excludes unreviewed).

Read `docs/PLAN.md` for architecture and the phased rollout. `docs/ai-plan.md` for the AI / multimodal-LLM subsystem (Doubao / Volc Ark). `docs/homework-check-plan.md` for homework grading. `docs/question-bank-capture-plan.md` for 题库 capture. `docs/nas-deployment.md` covers Docker + network access (Tailscale, etc.). `README.md` covers local dev workflow including MCP-driven debugging.

## What this is

A Chinese-language (语文) learning tool for the author's 1st-grade child. iPad-first, developed against the iOS Simulator on Mac. Backend self-hosted on a UGREEN DXP3800 (绿联私有云 3B75) NAS via Docker.

Goals (in plan order):
1. **MVP** — built-in 一年级人教版 word list, template-generated exercises (组词/造句/拼音/同音字), wrong-answer book.
2. **Import** — Markdown/text + multimodal LLM image → 字词库.
3. **Homework check** — photo graded with ✓/✗, parent confirm, universal wrong book (`docs/homework-check-plan.md`, **pending review**).
4. **AI 举一反三** — LLM-generated similar exercises seeded from wrong answers.

## Architecture (big picture)

Three-tier monorepo, **pnpm workspaces**:

```
apps/mobile         Expo (RN + TypeScript), expo-router, Zustand
services/api        Node 22 + Fastify + TS, SQLite (single file on NAS volume)
packages/shared     TS types shared across both — Word, Exercise, WrongRecord, Student, Homework*
```

The split exists for two reasons that should not be undone:

- **Backend lives on NAS, not in the app.** Phase-3 LLM calls go through the backend so API keys never reach the iPad. Don't move LLM calls client-side.
- **`packages/shared` is load-bearing.** Front and back must agree on `Exercise` shape; copying types instead of importing them will rot fast.

Data model has three levels — **字 (char) → 词 (word) → 句 (sentence)** — separated from day 1. **Phase 3+** wrong-book rows live in **`wrong_records`** (per-question: type, prompt, answers, optional `char_id`, nullable `image_id`, `source` practice|homework|manual). One table serves three readers: wrong-book filters `practice,homework`, the 题库 page filters `manual`. There is no legacy **`wrong_answers`** table (removed in phase 3 — no migration, no data carried over). `Exercise` is a TypeScript discriminated union (`type: 'pinyin-to-char' | 'word-formation' | 'fill-blank' | 'homophone'`); homework `question_type` is wider than `ExerciseType`.

`studentId` is part of every record from the start, even though there is currently one student. This avoids a future migration when sibling №2 starts school.

## Conventions

- **Backend address** is configurable in the app's settings screen — never hard-code the NAS IP.
- **No handwriting input** in MVP. Pinyin keyboard + multiple choice only. (Stroke recognition is a deep rabbit hole; revisit only if explicitly requested.)
- **Phase-1 exercise generation is deterministic templates, no LLM.** The LLM adapter (`services/api/src/llm/`) is phase-2+ only; don't sneak it into the practice loop.
- **No separate OCR provider.** Image → 字词 goes through the multimodal LLM (Doubao `doubao-seed-2-0-pro`) server-side; one adapter covers phase 2 (extract) and phase 3 (generate-similar). API key via `ARK_API_KEY` on NAS — never in the app.
- **Provider abstraction is load-bearing.** All LLM calls go through `LlmProvider` in `services/api/src/llm/index.ts`; new providers (Qwen-VL / Claude / DeepSeek) are new files in `providers/`, swapped via `LLM_PROVIDER` env. Don't bypass the interface.
- **Word-level pinyin** is currently a `''` stub in both `seed.ts` and `import/upsert.ts` — proper derivation (LLM extension or pinyin lib) is a deferred follow-up. **Don't write `charPinyin` into the word's `pinyin` column** — it's misleading data.
- **No migrations, by design.** `schema.sql` is `CREATE TABLE IF NOT EXISTS` only. Adding tables needs no reset (`applySchema` creates them and upserts the knowledge-point seed on every start); changing a column or a CHECK constraint means a destructive `pnpm --filter @syq/api reset --seed` — fine for a home project, but say so before running it, and remember the live db is on the NAS volume.
- **Strict TS extras are on** (`tsconfig.base.json`): `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess`. Hence the conditional-spread idiom for optional props (`...(q.bbox !== undefined ? { bbox: q.bbox } : {})` in `routes/questions.ts`) and `!`/guards on indexed access. Don't "simplify" these away.
- **Upload + row-mapping plumbing is centralized** — reuse, don't re-implement per route: MIME resolution in `http/image-mime.ts` (`resolveImageMime` / `imageMimeErrorMessage` — handles HEIC and filename fallback), multipart text fields in `http/multipart-fields.ts` (`fieldValue`), row→DTO in `db/wrong-records.ts` (`toWrongRecord` + `WrongRow`), question titles / char lookup in `questions/metadata.ts` (`questionTitle`, `resolveCharId`). Phase 3.5 lifted the last two out of `routes/homework-reviews.ts`; keep them shared.
- **Image persistence is deliberately asymmetric.** Homework photos are *not* stored (only a sha256, used as the LLM cache key); question-bank photos *are*. A decision, not an oversight — don't unify them.
- **Adding an LLM capability = four coordinated edits**, following `extractQuestions` as the template: method on `LlmProvider` (`llm/index.ts`) + a `*Cached` wrapper with its own LRU in `llm/cache.ts` (key = sha256(image)+grade+term) + prompt builder in `llm/prompts/` + zod schema in `llm/types.ts` validating model output. Each provider implements the method itself over the shared transport in `providers/openai-compat.ts` (`chatCompletion`, `stripJsonFence`) — Doubao passes `jsonObject: true`, Qwen must strip fences, so the ~35 lines of near-duplication are intentional. Both wrap the call in a `run()` that is retried once.
- **LLM route error contract**: `formatLlmClientError(err, action)` (`llm/errors.ts`) → **503** when the message contains `LLM 未配置`, **502** otherwise, with parent-facing Chinese text naming the right key/host per provider. Used by `routes/{questions,homework-reviews,llm}.ts`; new LLM routes should match.
- **Subject is a first-class field** (`chinese | math` on `wrong_records`, knowledge points, prompts). LLM cache keys include subject.
- **Agent tool convention**: one file per tool under `services/api/src/agent/tools/`, zod `parameters`, registered in `tools/index.ts`. Recoverable model mistakes return `{type:'error'}` so the model can retry.
- **Mastery is computed only by the program** (`learning/mastery.ts`) from `assessment_records` and is never exposed to the agent. `assessment_records` is **append-only** — corrections add a `diagnosed_by='parent'` row, never an update.
- **`runAgentTurn` and `generateThinkingQuestions` are uncached** — the two exceptions to the four-edit cache rule (a hit would replay a stale agent step, or hand out the same questions every time).
- **AI understands, program verifies** for math: answers and variant questions are re-checked by the arithmetic verifier, not trusted from the model.
- **`ARK_TOOLS_MODE` / `QWEN_TOOLS_MODE`** (`native` default, `json` = emulated tool calls) if a provider's function calling misbehaves.
- **Eval script is not in vitest**: `src/eval/run-diagnosis.ts` calls real models; only `diagnosis-cases.test.ts` (case validation) runs in the suite. Don't run it casually — it costs money.

## Workflow (overrides global CLAUDE.md)

This is a **private home project**. The NYT-wide rules in `~/.claude/CLAUDE.md` (worktree-only, no direct push to main, JIRA ticket in commit, `/nyt-flow:push` for PRs) **do not apply here**:

- Commit directly to `main`. No worktrees, no PRs, no JIRA.
- Standard `git add <specific files>` → `git commit` → `git push` is fine.
- Pre-commit gate is `pnpm -r typecheck` + `pnpm --filter @syq/api test`. **There is no ESLint / Prettier / Biome in this repo** — don't offer to "run the linter", and don't add one uninvited.
- `/deslop` (personal skill, `~/.claude/skills/deslop/`) — run it against the diff before committing to strip AI-slop: stray comments, over-defensive try/catch, `as any` casts, style inconsistent with the surrounding file.

## Output

When showing code changes in chat (review summaries, proposals, post-edit recaps), render them as **unified diffs** rather than full-file dumps or prose paraphrases. The Edit/Write tools still operate normally — this rule only governs what is shown to the user.

## Agent selection

Even outside NYT flow, the model-tier guidance still applies:
- **TypeScript work** (both `apps/mobile` and `services/api`) → `nyt-typescript:typescript-pro` agent.
- **Running commands** (tests, builds, docker) → `nyt-command:easy` first, escalate to `medium`/`hard` only on failure.
- **Architecture / debugging across files** → opus-tier agents; rote edits → haiku/sonnet.

## Commands

Tool versions are pinned in `mise.toml` (node 22.13.1, pnpm 9.12.3). `cd` into the repo with mise installed and they switch automatically.

Common scripts (run from repo root):

```
pnpm install                          # install workspace deps
pnpm --filter @syq/shared build       # rebuild shared types (api/mobile depend on dist/)
pnpm --filter @syq/api dev            # Fastify in watch mode → http://localhost:3000
pnpm --filter @syq/api seed           # load grade1 seed JSON into SQLite
pnpm --filter @syq/api reset          # drop all tables + recreate schema (destructive)
pnpm --filter @syq/api reset --seed   # reset then reload grade1 seed
pnpm --filter @syq/api typecheck
pnpm --filter @syq/api test           # vitest
pnpm --filter @syq/mobile start       # Expo dev server, then press i for iOS Simulator
pnpm --filter @syq/mobile typecheck
pnpm -r typecheck                     # everything
```

Backend defaults: `HOST=0.0.0.0 PORT=3000 DATABASE_PATH=./data/syq.db`. Override via env when running.

`services/api/.env` is auto-loaded by Node 22's `--env-file-if-exists=.env` baked into `dev`/`start`/`seed` scripts — no `dotenv` dep. Copy `.env.example` → `.env` for local LLM testing (`ARK_API_KEY` etc). NAS deploy passes the same vars via `docker run -e`.

Optional `WEB_DIR` env: when set to a directory containing `index.html` (e.g. `apps/mobile/dist` after `expo export -p web`), Fastify serves the bundle at `/` with SPA fallback. Unset for split dev. NAS deploy uses this to host the web frontend in the same container.

NAS deploy: `docker buildx` cross-compile on Mac → rsync tar to NAS → `docker run` on NAS (UGOS Docker has no compose plugin). Full steps in `docs/nas-deployment.md`. **Don't suggest `docker compose up -d` for NAS** — it won't work there. (`README.md` §部署 still says otherwise; it's stale.)

## Testing

Vitest lives **only in `services/api`** — `apps/mobile` has `"test": "echo \"no tests yet\""`, so `pnpm -r test` is effectively the API suite. UI flows stay manual, per the strategy note at the end of `docs/PLAN.md`.

Two kinds of test:

- **Pure functions** — `import/markdown`, `import/pinyin`, `http/image-mime`, `llm/prompts/*`, `llm/providers/*`. Plain in/out.
- **Route tests** — `routes/questions.test.ts` is the template: `openInMemory()` from `db/connection.js` → seed rows with raw `db.prepare(...)` → `buildServer({ db })` → `app.inject(...)`. No listening socket, no on-disk db; `buildServer`'s `db` option exists for exactly this. Multipart bodies are hand-assembled (`buildMultipart` helper in that file) — copy it rather than reinventing.

`vitest.config.ts` sets `IMAGE_DIR=.test-images` and the suite `rmSync`s that dir in `afterAll` — keep the cleanup when adding persisted-image tests.

```
pnpm --filter @syq/api test                                        # whole suite
pnpm --filter @syq/api exec vitest run src/routes/questions.test.ts # one file
pnpm --filter @syq/api exec vitest run -t 'unknown image id'        # one test by name
pnpm --filter @syq/api test:watch
```

## Local dev & debugging

Three workflows, all documented in `README.md` §1-§4:

1. **Split dev** (default for code changes): `pnpm --filter @syq/api dev` + `pnpm --filter @syq/mobile start`. NAS untouched.
2. **Local frontend → NAS backend**: Expo on Mac, settings page points at `http://<NAS_IP>:3000`. For verifying changes against real seed data.
3. **chrome-devtools MCP → NAS web**: open `http://<NAS_IP>:3000/` in MCP browser. Tests the production same-origin form (auto-detects API URL from `window.location.origin`). Use `take_snapshot` / `list_console_messages` / `evaluate_script` etc.

When updating frontend on NAS: `expo export -p web` → rsync `apps/mobile/dist/` to `/mnt/dm-0/docker/syq-study/web/` → `docker restart syq-study-api`.

## Verification

Each phase has a concrete done-criteria checklist in `docs/PLAN.md` under "验证 (Verification)" (phase 2 also has its own `docs/ai-plan.md` §8 checklist). Use them — don't declare a phase finished without walking the list end-to-end on the iPad (or Simulator + Expo Go), including the NAS-restart persistence check for phase 1.
