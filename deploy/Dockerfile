# Synan backend runtime image (Node 24 — matches CI and real-PostgreSQL test environment).
# Fast, minimal multi-stage build tuned for GCP Always Free e2-micro (1 GB RAM):
#   1. runtime-deps: extracts the exact 8 locked backend production packages from pnpm-lock.yaml
#      (skipping 450+ Expo/React-Native/Babel/PGlite/test packages) and installs them with npm.
#   2. builder: installs only esbuild@0.28.2 and compiles @synan/db and @synan/api (+ inlined
#      @synan/contracts) into standalone Node 24 ESM bundles.
#   3. runtime: inherits runtime-deps directly and copies only compiled dist/ + SQL migrations.

FROM node:24-slim AS runtime-deps

WORKDIR /app

COPY pnpm-lock.yaml ./
COPY scripts/extract-prod-deps.mjs ./scripts/extract-prod-deps.mjs

RUN node scripts/extract-prod-deps.mjs /app/package.json && \
    npm install --omit=dev --no-audit --no-fund --prefer-online && \
    rm -rf /root/.npm /app/pnpm-lock.yaml /app/scripts

FROM runtime-deps AS builder

RUN npm install --no-save --no-audit --no-fund --prefix /tmp/esbuild esbuild@0.28.2 && \
    rm -rf /root/.npm

COPY tsconfig.base.json ./
COPY packages/contracts/ ./packages/contracts/
COPY packages/db/ ./packages/db/
COPY apps/api/ ./apps/api/
COPY scripts/build-api.mjs ./scripts/build-api.mjs

RUN ESBUILD_PATH=/tmp/esbuild/node_modules/esbuild node scripts/build-api.mjs

FROM runtime-deps AS runtime

# Copy compiled bundles and SQL migrations.
COPY --from=builder /app/packages/db/dist ./packages/db/dist
COPY --from=builder /app/packages/db/migrations ./packages/db/migrations
COPY --from=builder /app/apps/api/dist ./apps/api/dist

# Writable directory for encrypted report exports (mounted as a Docker volume in production).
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
