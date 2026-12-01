#!/usr/bin/env bash
# Daily automated PostgreSQL backup for Synan production deployments.
#
# Creates an atomic, compressed PostgreSQL custom-format dump (`pg_dump -Fc -Z 6`)
# inside BACKUP_DIR (mode 0600), prunes local backups older than BACKUP_RETENTION_DAYS,
# and optionally uploads the dump to a private Google Cloud Storage bucket when
# BACKUP_GCS_BUCKET (e.g. gs://synan-ug-2026-pg-backups) is set in the environment
# or in deploy/.env.prod.
#
# Usage:
#   bash /opt/synan/deploy/backup-pg.sh
#
# Restore example:
#   docker compose -f deploy/docker-compose.yml --env-file deploy/.env.prod exec -T postgres \
#     pg_restore -U synan_admin -d synan --clean --if-exists < /var/backups/synan/<file>.dump
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/synan}"
COMPOSE_FILE="${COMPOSE_FILE:-$DEPLOY_DIR/deploy/docker-compose.yml}"
ENV_FILE="${ENV_FILE:-$DEPLOY_DIR/deploy/.env.prod}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/synan}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

read_env_key() {
  local key="$1"
  if [[ -f "$ENV_FILE" ]]; then
    grep -E "^${key}=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d '\r' || true
  fi
}

POSTGRES_USER="${POSTGRES_USER:-$(read_env_key POSTGRES_USER)}"
POSTGRES_DB="${POSTGRES_DB:-$(read_env_key POSTGRES_DB)}"
BACKUP_GCS_BUCKET="${BACKUP_GCS_BUCKET:-$(read_env_key BACKUP_GCS_BUCKET)}"

POSTGRES_USER="${POSTGRES_USER:-synan_admin}"
POSTGRES_DB="${POSTGRES_DB:-synan}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="$BACKUP_DIR/${POSTGRES_DB}-${STAMP}.dump"
TMP_FILE="${OUT_FILE}.tmp"

cleanup() {
  rm -f "$TMP_FILE"
}
trap cleanup EXIT

docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --compress=6 --no-owner --no-acl \
  > "$TMP_FILE"

if [[ ! -s "$TMP_FILE" ]]; then
  echo "[backup-pg] ERROR: empty dump produced for database $POSTGRES_DB" >&2
  exit 1
fi

chmod 600 "$TMP_FILE"
mv "$TMP_FILE" "$OUT_FILE"

SIZE_BYTES="$(wc -c < "$OUT_FILE" | tr -d ' ')"
echo "[backup-pg] wrote $OUT_FILE (${SIZE_BYTES} bytes)"

if [[ -n "$BACKUP_GCS_BUCKET" ]]; then
  DEST="${BACKUP_GCS_BUCKET%/}/$(basename "$OUT_FILE")"
  if command -v gcloud >/dev/null 2>&1; then
    gcloud storage cp "$OUT_FILE" "$DEST" --quiet
    echo "[backup-pg] uploaded $DEST"
  elif command -v gsutil >/dev/null 2>&1; then
    gsutil -q cp "$OUT_FILE" "$DEST"
    echo "[backup-pg] uploaded $DEST"
  else
    echo "[backup-pg] WARNING: BACKUP_GCS_BUCKET is set but neither gcloud nor gsutil is installed" >&2
    exit 1
  fi
fi

find "$BACKUP_DIR" -maxdepth 1 -type f -name "${POSTGRES_DB}-*.dump" -mtime +"$BACKUP_RETENTION_DAYS" -delete
echo "[backup-pg] pruned local dumps older than ${BACKUP_RETENTION_DAYS} days"
