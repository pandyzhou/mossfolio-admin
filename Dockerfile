FROM node:24-bookworm-slim AS assets
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git openssh-client ca-certificates tar && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production ASTRO_TELEMETRY_DISABLED=1
COPY --from=assets /app/dist ./dist
COPY --from=assets /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
USER node
CMD ["node","server/main.mjs"]
