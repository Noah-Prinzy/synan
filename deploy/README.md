# Synan Production Deployment (GCP Free Tier Backend + Vercel Web Apps)

This folder deploys Synan's backend (`apps/api`, `pg-boss` worker, PostgreSQL 17 with 4-role isolation, and Caddy auto-HTTPS) on a **GCP Always Free `e2-micro` VM**, while the three static web frontends (`/`, `/admin`, `/scan`) deploy to **Vercel** via [vercel.json](../vercel.json).

## 1. Provision the GCP Always Free VM

Requires `gcloud` logged in to a project with billing enabled (`e2-micro` in `us-central1` / `us-west1` / `us-east1` with a 30 GB `pd-standard` disk qualifies for GCP's Always Free tier).

```bash
GCP_PROJECT=your-gcp-project-id bash deploy/gcp-provision.sh
```

Note the printed static IP and `sslip.io` domain (e.g. `34-123-45-67.sslip.io`). Wait ~2 minutes for the VM's startup script to finish installing Docker and configuring the 2 GB swapfile.

## 2. Generate Production Secrets

```bash
node scripts/generate-prod-env.mjs \
  --api-domain 34-123-45-67.sslip.io \
  --web-origin https://your-project.vercel.app
```

Open `deploy/.env.prod` (git-ignored, `chmod 600`) and fill in:
- `BREVO_API_KEY` and `MAIL_FROM_EMAIL` (from Brevo → SMTP & API; uses HTTPS port 443 because GCP blocks outbound SMTP ports 25/465/587)
- `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` (at least 12 characters)

## 3. Upload Code & Start the Backend Stack

From your local machine:

```bash
# Sync repository (excluding node_modules/.git/dist) and .env.prod to the VM
gcloud compute ssh synan-api --zone=us-central1-a --command="sudo mkdir -p /opt/synan && sudo chown \$USER:\$USER /opt/synan"
tar --exclude='.git' --exclude='node_modules' --exclude='dist*' --exclude='test-results' -czf - . \
  | gcloud compute ssh synan-api --zone=us-central1-a --command="tar -xzf - -C /opt/synan"
gcloud compute scp deploy/.env.prod synan-api:/opt/synan/deploy/.env.prod --zone=us-central1-a

# Start Postgres 17, apply migrations + 4 roles, launch API, Worker, and Caddy HTTPS
gcloud compute ssh synan-api --zone=us-central1-a --command="
  cd /opt/synan &&
  chmod 600 deploy/.env.prod &&
  sudo docker compose -f deploy/docker-compose.yml --env-file deploy/.env.prod up -d --build
"
```

Create the initial Admin account (idempotent — safe to run again):

```bash
gcloud compute ssh synan-api --zone=us-central1-a --command="
  cd /opt/synan &&
  sudo docker compose -f deploy/docker-compose.yml --env-file deploy/.env.prod exec -T api \
    node apps/api/dist/bootstrap-admin.mjs
"
```

Verify HTTPS health & DB readiness:

```bash
curl -fsS https://34-123-45-67.sslip.io/healthz
curl -fsS https://34-123-45-67.sslip.io/readyz
```

## 4. Deploy the 3 Web Apps to Vercel

Link the project once and set `VITE_API_URL` to your Caddy HTTPS origin:

```bash
vercel link
printf 'https://34-123-45-67.sslip.io' | vercel env add VITE_API_URL production
vercel --prod
```

If your final Vercel URL differs from the placeholder you entered in `deploy/.env.prod`, update `WEB_ORIGIN` and `ALLOWED_ORIGINS` on the VM and recreate `api` and `worker`:

```bash
sudo docker compose -f deploy/docker-compose.yml --env-file deploy/.env.prod up -d api worker
```

## 5. Switching to a Custom Domain Later

Point an `A` record (e.g. `api.yourdomain.com`) to the VM's static IP, update `API_DOMAIN=api.yourdomain.com` in `/opt/synan/deploy/.env.prod`, restart `api`, `worker`, and `caddy`, and update `VITE_API_URL` in Vercel.

## 6. Automated Daily PostgreSQL Backups

`deploy/backup-pg.sh` writes compressed PostgreSQL custom-format dumps (`pg_dump --format=custom --compress=6`) to `/var/backups/synan` (mode `0600`), prunes local dumps older than 14 days, and optionally uploads each dump to `BACKUP_GCS_BUCKET` (e.g. `gs://synan-ug-2026-pg-backups`).

Run manually on the VM:

```bash
sudo bash /opt/synan/deploy/backup-pg.sh
```

Schedule daily at 03:15 UTC via `/etc/cron.d/synan-pg-backup`:

```text
15 3 * * * root /opt/synan/deploy/backup-pg.sh >> /var/log/synan-backup.log 2>&1
```

Restore from a dump:

```bash
sudo docker compose -f /opt/synan/deploy/docker-compose.yml --env-file /opt/synan/deploy/.env.prod \
  exec -T postgres pg_restore -U synan_admin -d synan --clean --if-exists < /var/backups/synan/<file>.dump
```
