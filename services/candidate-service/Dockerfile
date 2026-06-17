FROM node:20-alpine
WORKDIR /app
COPY services/candidate-service/package*.json ./
RUN npm install --production
COPY shared/ ./shared/
COPY services/candidate-service/ ./candidate-service/
WORKDIR /app/candidate-service
EXPOSE 4003
CMD ["node", "src/server.js"]
