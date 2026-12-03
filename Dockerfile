# syntax=docker/dockerfile:1.7
# Multi-stage build: deps -> build -> minimal runtime (Next.js standalone output).

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-alpine AS build
WORKDIR /app
# Railway passes its variables to the build only when they are declared as ARG. The commit (GitHub
# deploys) or else the deployment id (`railway up`) becomes Next's deploymentId: version-skew protection.
# Elsewhere pass one yourself: docker build --build-arg NEXT_DEPLOYMENT_ID=$(git rev-parse HEAD) .
ARG RAILWAY_GIT_COMMIT_SHA
ARG RAILWAY_DEPLOYMENT_ID
ARG NEXT_DEPLOYMENT_ID
ENV NEXT_TELEMETRY_DISABLED=1 \
    STANDALONE=1 \
    NEXT_DEPLOYMENT_ID=${NEXT_DEPLOYMENT_ID} \
    RAILWAY_GIT_COMMIT_SHA=${RAILWAY_GIT_COMMIT_SHA} \
    RAILWAY_DEPLOYMENT_ID=${RAILWAY_DEPLOYMENT_ID}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN echo "deployment id: ${NEXT_DEPLOYMENT_ID:-${RAILWAY_GIT_COMMIT_SHA:-${RAILWAY_DEPLOYMENT_ID:-none (version-skew reload off)}}}" && npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATA_DIR=/data
RUN addgroup -S app && adduser -S app -G app && mkdir -p /data && chown app:app /data
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/drizzle ./drizzle
# Licence texts travel with the image (AGPL-3.0 and the third-party notices).
COPY --from=build --chown=app:app /app/LICENSE /app/THIRD_PARTY_LICENSES ./
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/api/health" >/dev/null || exit 1
CMD ["node", "server.js"]
