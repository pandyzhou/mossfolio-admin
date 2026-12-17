# The only build context is the tested GitHub Actions artifact and the API.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git openssh-client ca-certificates tar && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production ASTRO_TELEMETRY_DISABLED=1
COPY dist ./dist
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY server ./server
USER node
CMD ["node","server/main.mjs"]
