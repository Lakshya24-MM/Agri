FROM node:22-slim
WORKDIR /app
COPY . .
ENV NODE_ENV=production PORT=3000
VOLUME /app/data
EXPOSE 3000
CMD ["node", "server/index.js"]
