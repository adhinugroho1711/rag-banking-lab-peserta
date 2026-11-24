# Image produksi API (Lab 5). Build dari root repo: docker compose --profile app build api
FROM oven/bun:1 AS base
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
RUN bun install --frozen-lockfile --production --filter "@rag/api" --filter "@rag/shared"
COPY packages/shared packages/shared
COPY apps/api apps/api
ENV NODE_ENV=production
EXPOSE 3000
USER bun
CMD ["sh", "-c", "cd packages/shared && bunx drizzle-kit migrate && cd /app/apps/api && bun src/server.ts"]
