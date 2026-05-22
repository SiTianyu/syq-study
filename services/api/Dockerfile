FROM node:20-alpine AS builder
RUN corepack enable
WORKDIR /repo

# Copy workspace manifests for caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY services/api/package.json services/api/

RUN pnpm install --frozen-lockfile

# Copy sources
COPY packages/shared packages/shared
COPY services/api services/api

RUN pnpm --filter @syq/shared build
RUN pnpm --filter @syq/api build
RUN pnpm --filter @syq/api deploy --prod /out

FROM node:20-alpine AS runner
WORKDIR /app
RUN apk add --no-cache wget && \
    addgroup -g 1000 -S app && \
    adduser -u 1000 -S -G app app

COPY --from=builder --chown=app:app /out/node_modules ./node_modules
COPY --from=builder --chown=app:app /out/dist ./dist
COPY --from=builder --chown=app:app /repo/services/api/src/db/schema.sql ./dist/db/schema.sql
COPY --from=builder --chown=app:app /repo/services/api/src/seed ./dist/seed

USER app
EXPOSE 3000
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/data/syq.db

VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/index.js"]
