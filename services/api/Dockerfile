FROM node:22.13.1-alpine AS builder
ARG NPM_REGISTRY=https://registry.npmmirror.com
RUN apk add --no-cache python3 make g++ && \
    npm config set registry "$NPM_REGISTRY" && \
    npm install -g pnpm@9.12.3 && \
    pnpm config set registry "$NPM_REGISTRY" && \
    pnpm config set fetch-retries 5 && \
    pnpm config set fetch-retry-mintimeout 20000 && \
    pnpm config set fetch-retry-maxtimeout 120000
WORKDIR /repo

# node-gyp 默认会从 unofficial-builds.nodejs.org 下载 node 头文件(musl 构建),国内必超时;
# 镜像自带头文件在 /usr/local/include/node,直接指过去。
ENV npm_config_nodedir=/usr/local

# Copy workspace manifests for caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY services/api/package.json services/api/

RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Copy sources
COPY packages/shared packages/shared
COPY services/api services/api

RUN pnpm --filter @syq/shared exec tsc --build --force && \
    ls -la packages/shared/dist/index.d.ts && \
    pnpm --filter @syq/api build && \
    pnpm --filter @syq/api deploy --prod /out

FROM node:22.13.1-alpine AS runner
WORKDIR /app
RUN apk add --no-cache wget && \
    mkdir -p /app/web && chown node:node /app/web

COPY --from=builder --chown=node:node /out/node_modules ./node_modules
COPY --from=builder --chown=node:node /out/dist ./dist
COPY --from=builder --chown=node:node /repo/services/api/src/db/schema.sql ./dist/db/schema.sql
COPY --from=builder --chown=node:node /repo/services/api/src/seed ./dist/seed

USER node
EXPOSE 3000
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/data/syq.db \
    WEB_DIR=/app/web

VOLUME ["/data", "/app/web"]

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/index.js"]
