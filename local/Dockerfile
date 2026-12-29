FROM node:24-bookworm-slim AS contracts
WORKDIR /app/protocol
COPY protocol/package*.json ./
RUN npm ci --no-fund --no-audit
COPY protocol/ ./
RUN npm test

FROM contracts AS access
WORKDIR /app
RUN ln -s /app/protocol/node_modules /app/node_modules
COPY local/ local/
RUN ./node_modules/.bin/tsc --noEmit --strict --skipLibCheck --target es2023 --module nodenext --allowImportingTsExtensions local/repositories/index.ts
COPY client/src/config.ts client/src/
COPY client/src/lib/*.ts client/src/lib/
CMD ["node", "local/server.mjs"]
