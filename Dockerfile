FROM node:24-bookworm-slim AS client
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci --no-fund --no-audit
COPY client/ ./
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

FROM client AS client-test
RUN npm run build && npm run lint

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
COPY client/src/lib/contribution.ts client/src/lib/
CMD ["node", "local/server.mjs"]

FROM python:3.13-slim-bookworm AS transformer
WORKDIR /app/TransformationService
COPY TransformationService/pyproject.toml .
RUN pip install --no-cache-dir .
COPY TransformationService/main.py .
USER 65534
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]

FROM transformer AS integration
USER root
COPY --from=access /usr/local/bin/node /usr/local/bin/node
COPY --from=access /app/ /app/
COPY TransformationService/test_protocol.py .
USER 65534
ENV HOME=/tmp
RUN --network=none python -m unittest -v

FROM scratch AS checks
COPY --from=client-test /app/client/dist/index.html /client.html
COPY --from=integration /app/TransformationService/test_protocol.py /test_protocol.py
