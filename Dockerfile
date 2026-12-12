FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# Paket sürümleri package-lock.json ile sabitlenir.
RUN npm ci --no-audit --no-fund
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Kargo eşiği/ücreti (isteğe bağlı; boşsa 1500 / 300). Derlemeye yazılır: Easypanel'de ortam değişkeni olarak verilir.
ARG KARGO_ESIK=
ARG KARGO_UCRETI=
# Derleme belleği sınırlı: 1 GB'lık sunucuda derleme diğer servisleri sıkıştırmasın.
RUN NODE_OPTIONS=--max-old-space-size=768 npm run build && npm prune --omit=dev && rm -rf .next/cache

FROM node:22-alpine
WORKDIR /app
# Çalışma belleği: site (NEXT_MEM_MB) + eşitleme işçisi (SYNC_MEM_MB) toplamı 1024 MB sınırının altında kalır.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 NEXT_MEM_MB=416 SYNC_MEM_MB=288
COPY --from=build --chown=node:node /app ./
# Fotoğraf deposu (IMAGE_DIR=/app/storage/img). Easypanel'de /app/storage'a "Volume" (adlandırılmış birim) bağlanır;
# boş yeni birim bu klasörün içeriğini ve sahipliğini (node) alır. "Bind" bağlamada sahiplik alınmaz: klasör node
# kullanıcısına yazılabilir değilse fotoğraflar veritabanında kalır (eşitleme günlüğünde UYARI görünür).
RUN mkdir -p /app/storage/img && chown -R node:node /app/storage
USER node
EXPOSE 3000
CMD ["node", "--max-old-space-size=96", "scripts/start.mjs"]
