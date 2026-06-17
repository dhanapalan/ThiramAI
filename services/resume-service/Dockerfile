FROM node:20-alpine
WORKDIR /app
COPY services/resume-service/package*.json ./
RUN npm install --production
COPY shared/ ./shared/
COPY services/resume-service/ ./resume-service/
WORKDIR /app/resume-service
RUN mkdir -p uploads/resumes
EXPOSE 4004
CMD ["node", "src/server.js"]
