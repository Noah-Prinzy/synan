# Synan backend runtime image (Node 24 — matches CI and real-PostgreSQL test environment).
# Builds only backend workspaces (@synan/contracts, @synan/db, @synan/api) to keep image size and
# memory footprint low on a GCP Always Free e2-micro VM (1 GB RAM).
FROM node:24-slim AS base

ENV PNPM_HOME="/pnpm"
ENV COREPACK_HOME="/pnpm/corepack"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate && chmod -R a+rX /pnpm

WORKDIR /app

# Copy workspace manifests and lockfile first for layer caching.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/db/package.json ./packages/db/
COPY apps/api/package.json ./apps/api/

# Install backend dependencies only (filtered workspace install; frozen lockfile).
RUN pnpm install --frozen-lockfile --filter @synan/api... --filter @synan/db...

# Copy backend source and SQL migrations.
COPY packages/contracts/ ./packages/contracts/
COPY packages/db/ ./packages/db/
COPY apps/api/ ./apps/api/

# Writable directory for encrypted report exports (mounted as a Docker volume in production).
# Avoid `chown -R /app`: copying up node_modules into a second layer stalls low-IOPS e2-micro disks.
RUN mkdir -p /data/reports && chown node:node /data/reports

USER node

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=5180
ENV REPORT_STORAGE_DIR=/data/reports

EXPOSE 5180

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5180) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["pnpm", "--filter", "@synan/api", "start"]
