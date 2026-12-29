FROM node:24-bookworm-slim
WORKDIR /app/client
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY . ./
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
