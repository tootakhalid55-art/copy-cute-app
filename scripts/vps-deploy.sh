#!/usr/bin/env bash
# Update deploy for Canar Accounting — run on the VPS (root) or via the
# GitHub Actions workflow. Pulls the branch, rebuilds, restarts the service,
# and verifies the app answers locally before reporting success.
set -euo pipefail

APP_DIR="/opt/canar-accounting"
SERVICE="canar-accounting"
BRANCH="${DEPLOY_BRANCH:-main}"
LOG="/tmp/canar-deploy.log"
umask 077
ENV_BACKUP="$(mktemp /tmp/canar-env-backup.XXXXXX)"

# Keep detailed deployment output private. The public status contains only
# release metadata; error logs can include customer data or credentials.
exec > >(tee "$LOG") 2>&1
publish_status() {
  local rc=$?
  local out="$APP_DIR/.output/public/deploy-status.txt"
  if [ -d "$APP_DIR/.output/public" ]; then
    {
      echo "exit_code=$rc"
      echo "finished_at=$(date -u +%FT%TZ)"
      echo "head=$(git -C "$APP_DIR" rev-parse HEAD 2>/dev/null || echo '?')"
    } > "$out" 2>/dev/null || true
    chmod 644 "$out" 2>/dev/null || true
  fi
  rm -f -- "$ENV_BACKUP"
}
trap publish_status EXIT

cd "$APP_DIR"
echo "== Fetching $BRANCH"
# .env is tracked in the repo with placeholder values; the server copy holds
# the real secrets — preserve it across the hard reset.
cp "$APP_DIR/.env" "$ENV_BACKUP" 2>/dev/null || true
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git reset --hard "origin/$BRANCH"
if [ -s "$ENV_BACKUP" ]; then
  cp "$ENV_BACKUP" "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
fi

echo "== Install & build"
npm ci
npm run build

echo "== Restart"
systemctl restart "$SERVICE"
sleep 4

code=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3001/ || echo 000)
echo "Local HTTP: $code"
if [ "$code" != "200" ]; then
  echo "!! App did not answer 200 after restart"
  journalctl -u "$SERVICE" --no-pager --lines=30
  exit 1
fi
echo "== Ensure storage buckets"
node --env-file="$APP_DIR/.env" "$APP_DIR/scripts/bootstrap-storage.mjs" || true
echo

# One-time domain migration (marker-gated, waits for DNS; see the script).
bash "$APP_DIR/scripts/migrate-domain.sh" || true

echo "== Deployed $(git rev-parse --short HEAD) OK"
