FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Derleme belleği sınırlı: 1 GB'lık sunucuda derleme diğer servisleri sıkıştırmasın.
RUN NODE_OPTIONS=--max-old-space-size=768 npm run build && npm prune --omit=dev && rm -rf .next/cache

FROM node:22-alpine
WORKDIR /app
# Çalışma belleği: site (NEXT_MEM_MB) + eşitleme işçisi (SYNC_MEM_MB) toplamı 1024 MB sınırının altında kalır.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 NEXT_MEM_MB=416 SYNC_MEM_MB=288
COPY --from=build --chown=node:node /app ./
USER node
EXPOSE 3000
CMD ["node", "--max-old-space-size=96", "scripts/start.mjs"]
