# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json prisma.config.ts ./
COPY prisma ./prisma
COPY packages/contracts ./packages/contracts
COPY apps/api ./apps/api

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm install --filter @drag-visual/api... --frozen-lockfile

RUN mkdir -p /root/.cache \
  && pnpm --filter @drag-visual/contracts build \
  && pnpm --filter @drag-visual/api prisma:generate \
  && pnpm --filter @drag-visual/api prisma:validate \
  && pnpm --filter @drag-visual/api build

FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=build /root/.cache /root/.cache
COPY --from=build /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml /app/prisma.config.ts ./
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /app/packages/contracts/node_modules ./packages/contracts/node_modules
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist

RUN mkdir -p /app/.runtime

EXPOSE 3000

CMD ["sh", "-c", "pnpm --filter @drag-visual/api exec prisma migrate deploy --config ../../prisma.config.ts && node apps/api/dist/main.js"]
