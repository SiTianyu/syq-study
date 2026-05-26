# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

Phase 1 scaffolding done. Three workspaces are wired up and typecheck passes:
- `packages/shared` — shared TS types
- `services/api` — Fastify + better-sqlite3, seed loader, MVP routes (students/chars/words/exercises/attempts/wrong-answers)
- `apps/mobile` — Expo + expo-router, screens for onboarding/index/practice/wrong-book/settings

Read `docs/PLAN.md` for architecture and the three-phase rollout. `docs/ai-plan.md` for the AI / multimodal-LLM subsystem (Doubao / Volc Ark; covers phase 2 image extraction and phase 3 generate-similar). `docs/nas-deployment.md` covers Docker + network access (Tailscale, etc.). `README.md` covers local dev workflow including MCP-driven debugging.

## What this is

A Chinese-language (语文) learning tool for the author's 1st-grade child. iPad-first, developed against the iOS Simulator on Mac. Backend self-hosted on a UGREEN DXP3800 (绿联私有云 3B75) NAS via Docker.

Goals (in plan order):
1. **MVP** — built-in 一年级人教版 word list, template-generated exercises (组词/造句/拼音/同音字), wrong-answer book.
2. **Import** — Markdown/text ingestion + camera OCR.
3. **AI 举一反三** — LLM-generated similar exercises seeded from wrong answers.

## Architecture (big picture)

Three-tier monorepo, **pnpm workspaces**:

```
apps/mobile         Expo (RN + TypeScript), expo-router, Zustand
services/api        Node 22 + Fastify + TS, SQLite (single file on NAS volume)
packages/shared     TS types shared across both — Word, Exercise, WrongAnswer, Student
```

The split exists for two reasons that should not be undone:

- **Backend lives on NAS, not in the app.** Phase-3 LLM calls go through the backend so API keys never reach the iPad. Don't move LLM calls client-side.
- **`packages/shared` is load-bearing.** Front and back must agree on `Exercise` shape; copying types instead of importing them will rot fast.

Data model has three levels — **字 (char) → 词 (word) → 句 (sentence)** — separated from day 1. Wrong answers point to the **字** level so phases 2 and 3 can reuse the same retrieval. `Exercise` is a TypeScript discriminated union (`type: 'pinyin-to-char' | 'word-formation' | 'fill-blank' | 'homophone'`); add new types as new union members, not as nullable fields on a fat object.

`studentId` is part of every record from the start, even though there is currently one student. This avoids a future migration when sibling №2 starts school.

## Conventions

- **Backend address** is configurable in the app's settings screen — never hard-code the NAS IP.
- **No handwriting input** in MVP. Pinyin keyboard + multiple choice only. (Stroke recognition is a deep rabbit hole; revisit only if explicitly requested.)
- **No AI in MVP.** Exercises in phase 1 are produced by deterministic templates over the seed word list. The LLM adapter (`services/api/src/llm/index.ts`) only lands in phase 3, behind a provider-agnostic interface so Claude/DeepSeek/OpenAI are swappable via env var.
- **OCR**, when added in phase 2, runs server-side (image upload → backend), not in the app. Provider TBD.

## Workflow (overrides global CLAUDE.md)

This is a **private home project**. The NYT-wide rules in `~/.claude/CLAUDE.md` (worktree-only, no direct push to main, JIRA ticket in commit, `/nyt-flow:push` for PRs) **do not apply here**:

- Commit directly to `main`. No worktrees, no PRs, no JIRA.
- Standard `git add <specific files>` → `git commit` → `git push` is fine.
- Tests and linters still expected to pass before commit.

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
pnpm --filter @syq/api typecheck
pnpm --filter @syq/api test           # vitest
pnpm --filter @syq/mobile start       # Expo dev server, then press i for iOS Simulator
pnpm --filter @syq/mobile typecheck
pnpm -r typecheck                     # everything
```

Backend defaults: `HOST=0.0.0.0 PORT=3000 DATABASE_PATH=./data/syq.db`. Override via env when running.

Optional `WEB_DIR` env: when set to a directory containing `index.html` (e.g. `apps/mobile/dist` after `expo export -p web`), Fastify serves the bundle at `/` with SPA fallback. Unset for split dev. NAS deploy uses this to host the web frontend in the same container.

NAS deploy: `docker buildx` cross-compile on Mac → rsync tar to NAS → `docker run` on NAS (UGOS Docker has no compose plugin). Full steps in `docs/nas-deployment.md`. **Don't suggest `docker compose up -d` for NAS** — it won't work there.

## Local dev & debugging

Three workflows, all documented in `README.md` §1-§4:

1. **Split dev** (default for code changes): `pnpm --filter @syq/api dev` + `pnpm --filter @syq/mobile start`. NAS untouched.
2. **Local frontend → NAS backend**: Expo on Mac, settings page points at `http://<NAS_IP>:3000`. For verifying changes against real seed data.
3. **chrome-devtools MCP → NAS web**: open `http://<NAS_IP>:3000/` in MCP browser. Tests the production same-origin form (auto-detects API URL from `window.location.origin`). Use `take_snapshot` / `list_console_messages` / `evaluate_script` etc.

When updating frontend on NAS: `expo export -p web` → rsync `apps/mobile/dist/` to `/mnt/dm-0/docker/syq-study/web/` → `docker restart syq-study-api`.

## Verification

Each phase has a concrete done-criteria checklist in `PLAN.md` under "验证 (Verification)". Use it — don't declare a phase finished without walking the list end-to-end on the iPad (or Simulator + Expo Go), including the NAS-restart persistence check for phase 1.
