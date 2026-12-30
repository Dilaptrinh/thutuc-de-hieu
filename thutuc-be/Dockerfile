# syntax=docker/dockerfile:1
# Stage dùng chung: cài pnpm đúng phiên bản lockfile
FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN npm install -g pnpm@12.31.0
ENV NEXT_TELEMETRY_DISABLED=1

# Cài dependency đầy đủ (gồm dev để build)
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Playwright là optionalDependencies: cài JS package, không tải trình duyệt ở đây
RUN pnpm install --frozen-lockfile

# Build TypeScript
FROM deps AS build
COPY tsconfig.json tsconfig.build.json drizzle.config.ts ./
COPY src ./src
RUN pnpm build

# API runtime: chỉ production deps, không kèm Playwright/trình duyệt
FROM base AS api
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod \
  && rm -rf node_modules/.pnpm/playwright@* node_modules/.pnpm/playwright-core@* node_modules/playwright node_modules/playwright-core \
  && pnpm store prune
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/db/migrations ./src/db/migrations
ENV MIGRATIONS_DIR=/app/src/db/migrations
EXPOSE 3000
USER node
CMD ["node", "dist/server.js"]

# Worker runtime: cần postgresql-client (pg_dump), Playwright + Chromium cho scraper dự phòng, timezone data
FROM build AS worker
ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    BACKUP_DIR=/backups
RUN apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client tzdata ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && pnpm exec playwright install --with-deps chromium \
  && chmod -R a+rX /ms-playwright \
  && mkdir -p /backups \
  && chown node:node /backups
USER node
CMD ["node", "dist/worker.js"]
