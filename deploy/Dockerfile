# Synan backend runtime image (Node 24 — matches CI and real-PostgreSQL test environment).
# Multi-stage build tuned for GCP Always Free e2-micro (1 GB RAM):
#   1. builder: single network pnpm install (store at /pnpm/store) + esbuild compilation of
#      @synan/db and @synan/api (+ inlined @synan/contracts) into standalone Node 24 ESM bundles.
#   2. runtime: copies /pnpm/store from builder so BuildKit serializes stages (avoiding two
#      concurrent pnpm installs thrashing 1 GB RAM) and installs --prod --offline in seconds,
#      then strips pnpm/corepack caches so containers run directly on `node` without tsx.

FROM node:24-slim AS builder

ENV PNPM_HOME="/pnpm"
ENV COREPACK_HOME="/pnpm/corepack"
ENV PNPM_STORE_DIR="/pnpm/store"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/db/package.json ./packages/db/
COPY apps/api/package.json ./apps/api/

RUN pnpm install --frozen-lockfile --store-dir=/pnpm/store --network-concurrency=4 --filter @synan/api... --filter @synan/db...

COPY packages/contracts/ ./packages/contracts/
COPY packages/db/ ./packages/db/
COPY apps/api/ ./apps/api/
COPY scripts/build-api.mjs ./scripts/build-api.mjs

RUN node scripts/build-api.mjs

FROM node:24-slim AS runtime

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/db/package.json ./packages/db/
COPY apps/api/package.json ./apps/api/

# Reuse the builder's pnpm binary and content-addressable store offline (zero network downloads),
# install production dependencies only, then remove /pnpm in the same layer.
COPY --from=builder /pnpm /pnpm
RUN PNPM_HOME=/pnpm COREPACK_HOME=/pnpm/corepack PATH="/pnpm:$PATH" sh -ec ' \
      corepack enable && \
      pnpm install --frozen-lockfile --offline --prod --store-dir=/pnpm/store --filter @synan/api... --filter @synan/db... && \
      rm -rf /pnpm /root/.cache /root/.local/share/pnpm \
    '

# Copy compiled bundles and SQL migrations.
COPY --from=builder /app/packages/db/dist ./packages/db/dist
COPY --from=builder /app/packages/db/migrations ./packages/db/migrations
COPY --from=builder /app/apps/api/dist ./apps/api/dist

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

CMD ["node", "apps/api/dist/main.mjs"]
