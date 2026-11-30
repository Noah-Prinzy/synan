#!/usr/bin/env bash
# Provisions a GCP Always Free e2-micro VM for the Synan backend (PostgreSQL 17 + API + Worker + Caddy).
#
# GCP Always Free eligible regions: us-central1, us-west1, us-east1 (30 GB pd-standard boot disk).
# Usage:
#   GCP_PROJECT=your-project-id bash deploy/gcp-provision.sh
# Optional overrides:
#   VM_NAME=synan-api  GCP_ZONE=us-central1-a  MACHINE_TYPE=e2-micro

set -euo pipefail

PROJECT="${GCP_PROJECT:?Set GCP_PROJECT to your Google Cloud project ID}"
VM_NAME="${VM_NAME:-synan-api}"
ZONE="${GCP_ZONE:-us-central1-a}"
REGION="${ZONE%-*}"
MACHINE_TYPE="${MACHINE_TYPE:-e2-micro}"
IP_NAME="${VM_NAME}-ip"
TAG="synan-https"

echo "==> Targeting project=${PROJECT} zone=${ZONE} vm=${VM_NAME} machine=${MACHINE_TYPE}"

# 1. Reserve a static external IP (free while attached to a running VM).
if ! gcloud compute addresses describe "${IP_NAME}" --project="${PROJECT}" --region="${REGION}" >/dev/null 2>&1; then
  echo "==> Creating static IP ${IP_NAME} in ${REGION}..."
  gcloud compute addresses create "${IP_NAME}" \
    --project="${PROJECT}" \
    --region="${REGION}" \
    --network-tier=STANDARD
fi
STATIC_IP="$(gcloud compute addresses describe "${IP_NAME}" --project="${PROJECT}" --region="${REGION}" --format='value(address)')"
SSLIP_DOMAIN="${STATIC_IP//./-}.sslip.io"
echo "==> Static IP: ${STATIC_IP} (sslip.io domain: https://${SSLIP_DOMAIN})"

# 2. Ensure HTTP/HTTPS firewall rule exists (port 80 needed for Let's Encrypt ACME HTTP-01 + redirect).
if ! gcloud compute firewall-rules describe "allow-${TAG}" --project="${PROJECT}" >/dev/null 2>&1; then
  echo "==> Creating firewall rule allow-${TAG} (tcp:80, tcp:443)..."
  gcloud compute firewall-rules create "allow-${TAG}" \
    --project="${PROJECT}" \
    --allow=tcp:80,tcp:443 \
    --target-tags="${TAG}" \
    --description="Allow HTTP/HTTPS to Synan Caddy reverse proxy"
fi

# 3. Create the Always Free e2-micro VM with 30 GB pd-standard disk, 2 GB swapfile, and Docker Engine.
if ! gcloud compute instances describe "${VM_NAME}" --project="${PROJECT}" --zone="${ZONE}" >/dev/null 2>&1; then
  echo "==> Creating VM ${VM_NAME}..."
  gcloud compute instances create "${VM_NAME}" \
    --project="${PROJECT}" \
    --zone="${ZONE}" \
    --machine-type="${MACHINE_TYPE}" \
    --boot-disk-size=30GB \
    --boot-disk-type=pd-standard \
    --image-family=debian-12 \
    --image-project=debian-cloud \
    --address="${STATIC_IP}" \
    --network-tier=STANDARD \
    --tags="${TAG}" \
    --metadata=startup-script='#!/usr/bin/env bash
set -euo pipefail
# Add 2 GB swapfile for headroom on 1 GB e2-micro RAM.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
  sysctl -w vm.swappiness=20
  echo "vm.swappiness=20" > /etc/sysctl.d/99-swap.conf
fi
# Install Docker Engine + Compose plugin + git if absent.
if ! command -v docker >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg git
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/debian/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
mkdir -p /opt/synan
'
else
  echo "==> VM ${VM_NAME} already exists."
fi

echo ""
echo "Next steps:"
echo "  1. Generate secrets locally:"
echo "     node scripts/generate-prod-env.mjs --api-domain ${SSLIP_DOMAIN} --web-origin https://<your-app>.vercel.app"
echo "  2. Fill BREVO_API_KEY, MAIL_FROM_EMAIL, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD in deploy/.env.prod"
echo "  3. Deploy code + env to the VM and start Docker Compose (see deploy/README.md)."
