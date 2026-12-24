#!/usr/bin/env bash
# Deploy syq-study to the NAS without touching the data volume.
#
# Flow: preflight (clean tree, typecheck, tests, schema guard) → buildx amd64 tar
#       → export web → rsync → on NAS: load, stop old, back up db, start new,
#       health check → success: drop old container; failure: roll back to old.
#
# Config lives in .env.deploy (see .env.deploy.example). Secrets (LLM keys) never
# leave the NAS: they are read from the running container once and kept in
# $NAS_ROOT/syq.env (chmod 600).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

SKIP_CHECKS=0 SKIP_WEB=0 ALLOW_DIRTY=0 ALLOW_SCHEMA_CHANGE=0
for arg in "$@"; do
  case "$arg" in
    --skip-checks) SKIP_CHECKS=1 ;;
    --skip-web) SKIP_WEB=1 ;;
    --allow-dirty) ALLOW_DIRTY=1 ;;
    --allow-schema-change) ALLOW_SCHEMA_CHANGE=1 ;;
    -h|--help)
      sed -n '2,10p' "$0"
      echo "Flags: --skip-checks --skip-web --allow-dirty --allow-schema-change"
      exit 0 ;;
    *) echo "unknown flag: $arg" >&2; exit 2 ;;
  esac
done

die() { echo "✗ $*" >&2; exit 1; }
step() { echo; echo "▶ $*"; }

[ -f .env.deploy ] || die ".env.deploy not found — copy .env.deploy.example and fill it in"
# shellcheck disable=SC1091
source .env.deploy
: "${NAS_HOST:?set NAS_HOST in .env.deploy}"
NAS_USER="${NAS_USER:-root}"
NAS_PORT="${NAS_PORT:-22}"
NAS_ROOT="${NAS_ROOT:-/mnt/dm-0/docker/syq-study}"
CONTAINER="${CONTAINER:-syq-study-api}"
IMAGE="${IMAGE:-syq-study-api}"
NPM_REGISTRY="${NPM_REGISTRY:-https://mirrors.cloud.tencent.com/npm/}"
BUILDER="${BUILDER:-syq-builder}"

CTL_DIR="$(mktemp -d)"
WORK_DIR="$(mktemp -d)"
# NAS_SSH_SOCKET: reuse an already-authenticated master (password-only NAS):
#   ssh -p 922 -M -S /tmp/nas.sock -o ControlPersist=2h -fN root@<nas>
# then NAS_SSH_SOCKET=/tmp/nas.sock ./scripts/deploy-nas.sh. The script never closes it.
if [ -n "${NAS_SSH_SOCKET:-}" ]; then
  trap 'rm -rf "$CTL_DIR" "$WORK_DIR"' EXIT
  SSH_OPTS=(-p "$NAS_PORT" -o ControlMaster=no -o ControlPath="$NAS_SSH_SOCKET")
else
  trap 'ssh -O exit -o ControlPath="$CTL_DIR/ctl" "$NAS_USER@$NAS_HOST" 2>/dev/null || true; rm -rf "$CTL_DIR" "$WORK_DIR"' EXIT
  SSH_OPTS=(-p "$NAS_PORT" -o ControlMaster=auto -o ControlPath="$CTL_DIR/ctl" -o ControlPersist=120)
fi
nas() { ssh "${SSH_OPTS[@]}" "$NAS_USER@$NAS_HOST" "$@"; }

# ---------- preflight ----------
step "Preflight"

SHA="$(git rev-parse --short HEAD)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  [ "$ALLOW_DIRTY" = 1 ] || die "tracked files have uncommitted changes — commit first so the deployed version is traceable (or --allow-dirty)"
  TAG="$SHA-dirty-$(date +%H%M%S)"
else
  TAG="$SHA"
fi
echo "image tag: $IMAGE:$TAG"

nas "true" || die "cannot ssh to $NAS_USER@$NAS_HOST:$NAS_PORT"

# Schema guard: removed/changed lines in schema.sql mean a column or CHECK changed,
# which needs a destructive reset. Additive CREATE TABLE IF NOT EXISTS is safe.
LAST_SHA="$(nas "cat '$NAS_ROOT/.deployed-sha' 2>/dev/null || true" | tr -d '[:space:]')"
if [ -n "$LAST_SHA" ] && git cat-file -e "$LAST_SHA^{commit}" 2>/dev/null; then
  BASE="$LAST_SHA"
else
  BASE="HEAD"
  echo "! no known last-deployed commit on NAS; comparing schema against HEAD only"
fi
REMOVED="$(git diff "$BASE" -- services/api/src/db/schema.sql | grep -E '^-[^-]' || true)"
if [ -n "$REMOVED" ]; then
  echo "schema.sql lines removed/changed since $BASE:"
  echo "$REMOVED"
  [ "$ALLOW_SCHEMA_CHANGE" = 1 ] || die "possible destructive schema change — it would NOT apply to the existing db (no migrations). Review, then --allow-schema-change"
fi

if [ "$SKIP_CHECKS" = 0 ]; then
  pnpm -r typecheck
  pnpm --filter @syq/api test
else
  echo "! skipping typecheck/tests"
fi

# ---------- build ----------
step "Build linux/amd64 image"
TAR_LOCAL="$WORK_DIR/syq-api.tar"
docker buildx inspect "$BUILDER" >/dev/null 2>&1 \
  || die "buildx builder '$BUILDER' missing — see docs/nas-deployment.md §2.3"
docker buildx build \
  --builder "$BUILDER" \
  --platform linux/amd64 \
  --build-arg "NPM_REGISTRY=$NPM_REGISTRY" \
  -t "$IMAGE:$TAG" -t "$IMAGE:latest" \
  -f services/api/Dockerfile \
  -o "type=docker,dest=$TAR_LOCAL" \
  .

if [ "$SKIP_WEB" = 0 ]; then
  step "Export web bundle"
  (cd apps/mobile && pnpm exec expo export -p web)
fi

# ---------- ship ----------
step "Upload"
RSYNC_SSH="ssh ${SSH_OPTS[*]}"
nas "mkdir -p '$NAS_ROOT'/{data,web,backups}"
rsync -aP -e "$RSYNC_SSH" "$TAR_LOCAL" "$NAS_USER@$NAS_HOST:/tmp/syq-api.tar"
if [ "$SKIP_WEB" = 0 ]; then
  rsync -a --delete -e "$RSYNC_SSH" apps/mobile/dist/ "$NAS_USER@$NAS_HOST:$NAS_ROOT/web/"
fi

# ---------- switch on NAS ----------
step "Switch container on NAS"
nas bash -s -- "$NAS_ROOT" "$CONTAINER" "$IMAGE" "$TAG" "$SHA" <<'REMOTE'
set -uo pipefail
ROOT="$1" NAME="$2" IMG="$3" TAG="$4" SHA="$5"
PREV="$NAME-prev"
ENV_FILE="$ROOT/syq.env"
TS="$(date +%Y%m%d-%H%M%S)"

# 1. env file: bootstrap once from the running container (whitelist, so image-baked vars stay out)
if [ ! -f "$ENV_FILE" ]; then
  docker inspect "$NAME" >/dev/null 2>&1 || { echo "✗ no $ENV_FILE and no existing container to copy env from"; exit 1; }
  (umask 077
   docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$NAME" \
     | grep -E '^(NODE_ENV|DATABASE_PATH|IMAGE_DIR|LOG_LEVEL|PORT|HOST|LLM_|ARK_|QWEN_|DASHSCOPE_)' > "$ENV_FILE")
  echo "created $ENV_FILE from running container"
fi
grep -q '^DATABASE_PATH=/data/' "$ENV_FILE" \
  || { echo "✗ $ENV_FILE must set DATABASE_PATH=/data/... (data volume path)"; exit 1; }

# 2. load image
docker load -i /tmp/syq-api.tar && rm -f /tmp/syq-api.tar || { echo "✗ docker load failed"; exit 1; }

# 3. stop old (clean stop → db/wal consistent), back up, keep as fallback
HAD_OLD=0
if docker inspect "$NAME" >/dev/null 2>&1; then
  HAD_OLD=1
  docker rm -f "$PREV" >/dev/null 2>&1 || true
  docker stop -t 30 "$NAME" >/dev/null
  mkdir -p "$ROOT/backups/$TS"
  cp -a "$ROOT"/data/syq.db* "$ROOT/backups/$TS/" 2>/dev/null || echo "! no syq.db to back up (first deploy?)"
  echo "backup: $ROOT/backups/$TS ($(du -sh "$ROOT/backups/$TS" | cut -f1))"
  docker rename "$NAME" "$PREV"
fi

# 4. start new
WEB_MOUNT=()
[ -f "$ROOT/web/index.html" ] && WEB_MOUNT=(-v "$ROOT/web:/app/web:ro")
docker run -d \
  --name "$NAME" \
  --restart unless-stopped \
  -p 3000:3000 \
  --env-file "$ENV_FILE" \
  -v "$ROOT/data:/data" \
  "${WEB_MOUNT[@]}" \
  --health-cmd="wget -qO- http://localhost:3000/health" \
  --health-interval=30s --health-timeout=5s --health-retries=3 \
  "$IMG:$TAG" >/dev/null

# 5. health check (up to 40s)
OK=0
for _ in $(seq 1 20); do
  if docker exec "$NAME" wget -qO- http://localhost:3000/health >/dev/null 2>&1; then OK=1; break; fi
  sleep 2
done

if [ "$OK" = 1 ]; then
  echo "✓ $NAME healthy on $IMG:$TAG"
  docker logs "$NAME" 2>&1 | grep -i "serving static" || echo "! no 'serving static' line (web not mounted?)"
  [ "$HAD_OLD" = 1 ] && docker rm "$PREV" >/dev/null
  echo "$SHA" > "$ROOT/.deployed-sha"
  ls -1dt "$ROOT"/backups/*/ 2>/dev/null | tail -n +8 | xargs -r rm -rf
  exit 0
fi

# 6. roll back
echo "✗ health check failed — logs:"
docker logs --tail 40 "$NAME" 2>&1
docker rm -f "$NAME" >/dev/null 2>&1
if [ "$HAD_OLD" = 1 ]; then
  docker rename "$PREV" "$NAME" && docker start "$NAME" >/dev/null \
    && echo "↩ rolled back to previous container (db backup at $ROOT/backups/$TS)"
fi
exit 1
REMOTE

step "Done — $IMAGE:$TAG"
echo "Verify: open http://$NAS_HOST:3000/ and check wrong-book / question-bank still show old data."
