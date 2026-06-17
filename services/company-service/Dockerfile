FROM node:20-alpine
WORKDIR /app
COPY services/company-service/package*.json ./
RUN npm install --production
COPY shared/ ./shared/
COPY services/company-service/ ./company-service/
WORKDIR /app/company-service
EXPOSE 4001
CMD ["node", "src/server.js"]
