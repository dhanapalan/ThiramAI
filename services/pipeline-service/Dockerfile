FROM node:20-alpine
WORKDIR /app
COPY services/pipeline-service/package*.json ./
RUN npm install --production
COPY shared/ ./shared/
COPY services/pipeline-service/ ./pipeline-service/
WORKDIR /app/pipeline-service
EXPOSE 4006
CMD ["node", "src/server.js"]
