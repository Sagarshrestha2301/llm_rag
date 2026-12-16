# syntax=docker/dockerfile:1.7
# BullMQ worker image. It uses the same compiled API build and starts the worker entrypoint.
# Build context is the repository root:
#   docker build -f infrastructure/docker/worker.Dockerfile -t documind-worker .
FROM node:22-alpine AS build
WORKDIR /app

COPY apps/api/package.json apps/api/package-lock.json ./
RUN npm ci

COPY apps/api/tsconfig.json ./
COPY apps/api/src ./src
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY apps/api/package.json apps/api/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist

# Shared with the API as /storage (see api.Dockerfile).
RUN mkdir -p /storage && chown -R node:node /storage

USER node
CMD ["node", "dist/worker.js"]
