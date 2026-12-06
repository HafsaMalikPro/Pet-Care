# syntax=docker/dockerfile:1.7
FROM node:22-bookworm-slim AS base
RUN corepack enable && corepack prepare pnpm@11.17.0 --activate
WORKDIR /app
ENV MONOREPO_ROOT=/app NEXT_TELEMETRY_DISABLED=1

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN sed -i '/^virtualStoreDir:/d' pnpm-workspace.yaml
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --filter frontend...
COPY frontend frontend
# Build-time settings. Next.js resolves rewrites and inlines NEXT_PUBLIC_* values during `next build`, so these
# must be passed as build args (setting them only at runtime has no effect on them):
#   NEXT_PUBLIC_API_URL  production: the public https API origin (the browser calls it directly; no rewrite)
#   API_INTERNAL_URL     same-origin setups only: where the /api/v1 rewrite proxies to (e.g. http://api:4000)
ARG NEXT_PUBLIC_API_URL
ARG API_INTERNAL_URL
ARG NEXT_PUBLIC_LEGAL_ENTITY
ARG NEXT_PUBLIC_CONTACT_EMAIL
ARG NEXT_PUBLIC_LEGAL_ADDRESS
ARG NEXT_PUBLIC_SOCKET_URL
ARG NEXT_PUBLIC_STORAGE_ORIGIN
RUN pnpm --filter frontend build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app /app
WORKDIR /app/frontend
RUN groupadd --system app && useradd --system --gid app --home /app app
USER app
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-p", "3000"]
