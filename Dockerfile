FROM node:20-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build

EXPOSE 3100

ENV NODE_ENV=production
ENV TRANSPORT=http
ENV PORT=3100

CMD ["node", "dist/index.js"]
