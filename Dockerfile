FROM node:24-slim

RUN npm install -g pnpm@12.23.0

WORKDIR /app
RUN chown node:node /app

USER node

COPY --chown=node:node package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi

COPY --chown=node:node . .

EXPOSE 5173 3001
CMD ["pnpm", "dev"]
