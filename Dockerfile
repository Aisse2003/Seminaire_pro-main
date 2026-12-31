FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build && mkdir -p /data/uploads /data/documents && chown -R node:node /data
ENV NODE_ENV=production PORT=5000 UPLOAD_DIR=/data/uploads DOCUMENT_DIR=/data/documents
USER node
EXPOSE 5000
CMD ["sh", "-c", "npx prisma migrate deploy && node scripts/creer-admin.js && exec node dist/index.js"]
