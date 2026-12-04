# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS build
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/web ./apps/web

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm install --filter @drag-visual/web... --frozen-lockfile

ARG VITE_API_BASE_URL=""
ARG VITE_PUBLIC_BASE="/"
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_PUBLIC_BASE=$VITE_PUBLIC_BASE
ENV NODE_ENV=production

RUN pnpm --filter @drag-visual/web build

FROM nginx:1.27-alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
