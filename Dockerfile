FROM node:20-alpine
WORKDIR /app

# Copy package manifests first for layer caching
COPY package*.json ./
COPY server/package*.json ./server/
COPY cli/package*.json ./cli/

RUN npm ci

# Copy source
COPY server/ ./server/
COPY cli/    ./cli/
COPY web/    ./web/

EXPOSE 3000 2222

CMD ["npx", "tsx", "server/src/index.ts"]
