# syntax=docker/dockerfile:1.7
# Express API image. Build context is the repository root:
#   docker build -f infrastructure/docker/api.Dockerfile -t documind-api .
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

# The pdf_storage volume is mounted at /storage; the node user must own it so uploads can
# create per-user directories. Ownership is set here so the first container to initialise
# an empty named volume leaves it writable for the API and worker.
RUN mkdir -p /storage && chown -R node:node /storage

USER node
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4000/api/health >/dev/null 2>&1 || exit 1

CMD ["node", "dist/index.js"]
