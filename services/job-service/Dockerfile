FROM node:20-alpine
WORKDIR /app
COPY services/job-service/package*.json ./
RUN npm install --production
COPY shared/ ./shared/
COPY services/job-service/ ./job-service/
WORKDIR /app/job-service
EXPOSE 4002
CMD ["node", "src/server.js"]
