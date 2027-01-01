# Multi-stage production Dockerfile for Google Cloud Run / Docker hosts
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package*.json ./
RUN npm ci --omit=dev && npm install --no-save tsx

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/server.ts /app/server*.ts ./
COPY --from=builder /app/firebase-applet-config.json /app/firestore.rules /app/storage.rules /app/firestore.indexes.json /app/database.rules.json ./

EXPOSE 8080
CMD ["npx", "tsx", "server.ts"]
