# Build from the top folder of the repo:
#   docker build -f apps/server/Dockerfile -t solitaire-clash-server .
# The server runs its TypeScript directly, so there is no build step.
FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

# The pnpm version comes from "packageManager" in package.json.
RUN corepack enable pnpm
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/server ./apps/server
RUN pnpm install --prod --frozen-lockfile --filter "@solitaire-clash/server..."

USER node
WORKDIR /app/apps/server
EXPOSE 2567
CMD ["node", "src/main.ts"]
