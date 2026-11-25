# syntax=docker/dockerfile:1.7
# PetCare API and worker (same image; the worker runs `node dist/worker.js`).
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@11.17.0 --activate
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
# The repository pins a developer-machine virtual store path (iCloud workaround); use pnpm's default in images.
RUN sed -i '/^virtualStoreDir:/d' pnpm-workspace.yaml
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --filter backend...
COPY backend backend
RUN pnpm --filter backend exec prisma generate && pnpm --filter backend build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app /app
WORKDIR /app/backend
RUN groupadd --system app && useradd --system --gid app --home /app app && mkdir -p /app/backend/storage && chown -R app:app /app/backend/storage
USER app
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
