# Image produksi worker pipeline (Lab 5)
FROM oven/bun:1
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
RUN bun install --frozen-lockfile --production --filter "@rag/worker" --filter "@rag/shared"
COPY packages/shared packages/shared
COPY apps/worker apps/worker
ENV NODE_ENV=production
WORKDIR /app/apps/worker
RUN mkdir -p .tessdata && chown bun .tessdata
USER bun
CMD ["bun", "src/index.ts"]
