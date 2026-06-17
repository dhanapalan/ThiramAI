FROM node:20-alpine AS builder
WORKDIR /app
COPY services/coding-assessment-service/package.json services/coding-assessment-service/package-lock.json* ./
RUN npm install
COPY services/coding-assessment-service/ .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY services/coding-assessment-service/package.json services/coding-assessment-service/package-lock.json* ./
RUN npm install --omit=dev
COPY --from=builder /app/dist ./dist
EXPOSE 4008
CMD ["node", "dist/index.js"]
