# A local build compiles Vben. CI uses the exact bundle tested by Chromium.
ARG UI_STAGE=build-ui
FROM node:24-bookworm-slim AS build-ui
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates tar && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY scripts ./scripts
RUN PATH="/app/node_modules/.bin:$PATH" node scripts/vben.mjs --prepare
COPY index.html vite.config.ts ./
COPY src ./src
RUN npm run build

FROM scratch AS tested-ui
COPY dist /app/dist

FROM ${UI_STAGE} AS assets

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git openssh-client ca-certificates tar && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production ASTRO_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=assets /app/dist ./dist
COPY server ./server
USER node
CMD ["node","server/main.mjs"]
