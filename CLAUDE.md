# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

**Phase 1 (MVP)** ✅ shipped. Practice loop, wrong-answer book, NAS deploy all verified end-to-end (iOS Simulator + Expo Web + NAS web). Seed covers 一年级上下册 ~700 字 / 252 词.

**Phase 2 (Import + 多模态 LLM)** ✅ shipped (2026-05):
- Backend: `POST /api/import/markdown`, `POST /api/import/confirm`, `POST /api/llm/extract-from-image`; LRU+TTL cache; `extractFromImage` live; `generateSimilar` still phase-4 stub (501).
- Frontend: `app/library/{import,preview,add}.tsx` + `ImagePicker` (web drag/paste/HEIC + native picker) + client JPEG compression.
- Provider: 豆包 `doubao-seed-2-0-pro` (`LLM_PROVIDER=doubao`) + Qwen `qwen3-vl-plus` (`LLM_PROVIDER=qwen`, 阿里云百炼/DashScope, 公司网络拦截火山方舟时的备用; Qwen3-VL 最新代旗舰). Both share `providers/openai-compat.ts`. Deferred: word-level pinyin `''` stub; `LLM_MONTHLY_BUDGET_CNY`; per-`studentId` rate limit.

**Phase 3 (Homework check + universal wrong book)** ✅ **implemented** (2026-05-25); device/NAS verification still pending — [`docs/homework-check-plan.md`](docs/homework-check-plan.md) (APPROVED). Summary: [`docs/PLAN.md`](docs/PLAN.md) §第三期.
- Backend: `homework_reviews` / `homework_review_items` / `wrong_records` (all in `schema.sql`; no `wrong_answers` table, no migration step); `gradeHomework` + `/api/homework-reviews/*`; `GET /api/wrong-records`.
- Frontend: `app/homework/{check,review/[id]}.tsx`, `HomeworkImageOverlay`, updated wrong-book + home card.
- Practice attempts write `wrong_records` (`source=practice`).

**Phase 4 (举一反三)** not started. `generateSimilar` uses `WrongRecord` (501 until phase 4).

Read `docs/PLAN.md` for architecture and the phased rollout. `docs/ai-plan.md` for the AI / multimodal-LLM subsystem (Doubao / Volc Ark). `docs/homework-check-plan.md` for homework grading. `docs/nas-deployment.md` covers Docker + network access (Tailscale, etc.). `README.md` covers local dev workflow including MCP-driven debugging.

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

Data model has three levels — **字 (char) → 词 (word) → 句 (sentence)** — separated from day 1. **Phase 3+** wrong-book rows live in **`wrong_records`** (per-question: type, prompt, answers, optional `char_id`, `source` practice|homework). There is no legacy **`wrong_answers`** table (removed in phase 3 — no migration, no data carried over). `Exercise` is a TypeScript discriminated union (`type: 'pinyin-to-char' | 'word-formation' | 'fill-blank' | 'homophone'`); homework `question_type` is wider than `ExerciseType`.

`studentId` is part of every record from the start, even though there is currently one student. This avoids a future migration when sibling №2 starts school.

## Conventions

- **Backend address** is configurable in the app's settings screen — never hard-code the NAS IP.
- **No handwriting input** in MVP. Pinyin keyboard + multiple choice only. (Stroke recognition is a deep rabbit hole; revisit only if explicitly requested.)
- **Phase-1 exercise generation is deterministic templates, no LLM.** The LLM adapter (`services/api/src/llm/`) is phase-2+ only; don't sneak it into the practice loop.
- **No separate OCR provider.** Image → 字词 goes through the multimodal LLM (Doubao `doubao-seed-2-0-pro`) server-side; one adapter covers phase 2 (extract) and phase 3 (generate-similar). API key via `ARK_API_KEY` on NAS — never in the app.
- **Provider abstraction is load-bearing.** All LLM calls go through `LlmProvider` in `services/api/src/llm/index.ts`; new providers (Qwen-VL / Claude / DeepSeek) are new files in `providers/`, swapped via `LLM_PROVIDER` env. Don't bypass the interface.
- **Word-level pinyin** is currently a `''` stub in both `seed.ts` and `import/upsert.ts` — proper derivation (LLM extension or pinyin lib) is a deferred follow-up. **Don't write `charPinyin` into the word's `pinyin` column** — it's misleading data.

## Workflow (overrides global CLAUDE.md)

This is a **private home project**. The NYT-wide rules in `~/.claude/CLAUDE.md` (worktree-only, no direct push to main, JIRA ticket in commit, `/nyt-flow:push` for PRs) **do not apply here**:

- Commit directly to `main`. No worktrees, no PRs, no JIRA.
- Standard `git add <specific files>` → `git commit` → `git push` is fine.
- Tests and linters still expected to pass before commit.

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

NAS deploy: `docker buildx` cross-compile on Mac → rsync tar to NAS → `docker run` on NAS (UGOS Docker has no compose plugin). Full steps in `docs/nas-deployment.md`. **Don't suggest `docker compose up -d` for NAS** — it won't work there.

## Local dev & debugging

Three workflows, all documented in `README.md` §1-§4:

1. **Split dev** (default for code changes): `pnpm --filter @syq/api dev` + `pnpm --filter @syq/mobile start`. NAS untouched.
2. **Local frontend → NAS backend**: Expo on Mac, settings page points at `http://<NAS_IP>:3000`. For verifying changes against real seed data.
3. **chrome-devtools MCP → NAS web**: open `http://<NAS_IP>:3000/` in MCP browser. Tests the production same-origin form (auto-detects API URL from `window.location.origin`). Use `take_snapshot` / `list_console_messages` / `evaluate_script` etc.

When updating frontend on NAS: `expo export -p web` → rsync `apps/mobile/dist/` to `/mnt/dm-0/docker/syq-study/web/` → `docker restart syq-study-api`.

## Verification

Each phase has a concrete done-criteria checklist in `docs/PLAN.md` under "验证 (Verification)" (phase 2 also has its own `docs/ai-plan.md` §8 checklist). Use them — don't declare a phase finished without walking the list end-to-end on the iPad (or Simulator + Expo Go), including the NAS-restart persistence check for phase 1.
