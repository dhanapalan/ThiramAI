FROM node:20-alpine AS builder
WORKDIR /app
COPY services/notification-service/package.json services/notification-service/package-lock.json* ./
RUN npm install
COPY services/notification-service/ .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY services/notification-service/package.json services/notification-service/package-lock.json* ./
RUN npm install --omit=dev
COPY --from=builder /app/dist ./dist
EXPOSE 4007
CMD ["node", "dist/index.js"]
