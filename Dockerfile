FROM node:24-slim

RUN npm install -g pnpm@12.23.0

WORKDIR /app
RUN mkdir -p /data && chown node:node /app /data

USER node

ENV PNPM_STORE_DIR="/app/node_modules/.pnpm-store"
RUN pnpm config set store-dir /app/node_modules/.pnpm-store --global

COPY --chown=node:node package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi

COPY --chown=node:node . .

EXPOSE 5173 3001
CMD ["pnpm", "dev"]
