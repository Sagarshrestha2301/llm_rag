# syntax=docker/dockerfile:1.7
# React frontend image: Vite build served by nginx, which also reverse-proxies /api to the
# API container so the browser sees one origin (no CORS, first-party session cookie).
# Build context is the repository root:
#   docker build -f infrastructure/docker/web.Dockerfile --build-arg VITE_API_BASE_URL= -t documind-web .
FROM node:22-alpine AS build
WORKDIR /app

# Empty value means "call /api on the same origin", which nginx proxies to the API service.
ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci

COPY apps/web/ ./
RUN npm run build

FROM nginx:1.29-alpine AS runtime
COPY infrastructure/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null 2>&1 || exit 1
