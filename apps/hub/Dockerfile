# Build stage (build from repository root: docker build -f apps/hub/Dockerfile .)
FROM node:22-alpine AS builder

WORKDIR /app

# Copy workspace manifests first for dependency layer caching
COPY package.json package-lock.json ./
COPY packages/common/package.json ./packages/common/
COPY apps/hub/package.json ./apps/hub/
COPY apps/extension/package.json ./apps/extension/
COPY apps/native/package.json ./apps/native/

RUN npm ci --workspace=apps/hub --workspace=packages/common --include-workspace-root

# Copy shared and Hub source files
COPY packages/common ./packages/common
COPY apps/hub ./apps/hub

# Optional build-time overrides (if omitted, Vite reads apps/hub/.env if present or falls back to defaults)
ARG VITE_API_URL
ARG VITE_ALLOW_CUSTOM_URL
ARG VITE_BASE_PATH

RUN npm run build:hub

# Final runtime stage
FROM nginx:1.27-alpine

RUN rm -f /etc/nginx/conf.d/default.conf
COPY apps/hub/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/hub/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO /dev/null http://127.0.0.1:80/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
