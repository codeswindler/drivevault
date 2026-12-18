#!/usr/bin/env bash
# Installs or updates DriveVault on this VPS. Safe to re-run: every run pulls the latest
# code, rebuilds, applies the schema and restarts only DriveVault's containers.
#
#   First time:  ./deploy/vps/install.sh   (asks for the owner email; or set ADMIN_EMAIL=...)
#   Updates:     ./deploy/vps/install.sh
#
# It never prints secrets. Other sites on this server are not touched, apart from adding
# one nginx site file (drivevault) and reloading nginx after `nginx -t` passes.
set -euo pipefail

DOMAIN="${DOMAIN:-drivevault.choicenetworks.ke}"
REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$REPO_DIR/deploy/vps/.env.production"
COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$REPO_DIR/docker-compose.prod.yml")

say() { printf '\n==> %s\n' "$*"; }
need() { command -v "$1" >/dev/null || { echo "Missing: $1. $2" >&2; exit 1; }; }

need docker "Install Docker Engine: https://docs.docker.com/engine/install/ubuntu/"
docker compose version >/dev/null 2>&1 || { echo "Missing the Docker Compose plugin (docker-compose-plugin)." >&2; exit 1; }
need nginx "This script expects the server's existing nginx."
docker info >/dev/null 2>&1 || { echo "Your user can't run Docker. Run: sudo usermod -aG docker \$USER, then log out, log back in and re-run." >&2; exit 1; }
need openssl ""

cd "$REPO_DIR"
if [ -d .git ]; then say "Updating code"; git pull --ff-only; fi

port_in_use() { ss -ltnH 2>/dev/null | awk '{print $4}' | grep -E "[:.]$1\$" >/dev/null; }

if [ ! -f "$ENV_FILE" ]; then
  if [ -z "${ADMIN_EMAIL:-}" ]; then read -rp "Owner email for the first admin login: " ADMIN_EMAIL; fi
  [[ "$ADMIN_EMAIL" == *@*.* ]] || { echo "That doesn't look like an email address." >&2; exit 1; }

  # Pick a port nothing else on this server listens on (other projects stay untouched).
  PORT="${DRIVEVAULT_HTTP_PORT:-8480}"
  while port_in_use "$PORT"; do PORT=$((PORT + 1)); done
  echo "Using free local port $PORT (bound to 127.0.0.1 only)"

  say "Generating secrets in deploy/vps/.env.production (readable by you only)"
  umask 077
  gen() { openssl rand -base64 36 | tr -d '/+=' | cut -c1-40; }
  ADMIN_PASSWORD="$(gen | cut -c1-20)"
  {
    echo "# Generated $(date -u +%F). Keep this file private and include it in server backups."
    echo "MYSQL_ROOT_PASSWORD=$(gen)"
    echo "MYSQL_PASSWORD=$(gen)"
    echo "RABBITMQ_PASSWORD=$(gen)"
    echo "REDIS_PASSWORD=$(gen)"
    echo "SECRETS_KEY=$(gen)"
    echo "METRICS_TOKEN=$(gen)"
    echo "ADMIN_EMAIL=$ADMIN_EMAIL"
    echo "ADMIN_PASSWORD=$ADMIN_PASSWORD"
    echo "DRIVEVAULT_HTTP_PORT=$PORT"
  } > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  FIRST_INSTALL=1
fi

PORT="$(grep '^DRIVEVAULT_HTTP_PORT=' "$ENV_FILE" | cut -d= -f2)"
ADMIN_EMAIL="$(grep '^ADMIN_EMAIL=' "$ENV_FILE" | cut -d= -f2)"
if port_in_use "$PORT" && ! docker ps --format '{{.Names}} {{.Ports}}' | grep "drivevault-portal.*127.0.0.1:$PORT->" >/dev/null; then
  echo "Port $PORT is now used by something else. Change DRIVEVAULT_HTTP_PORT in $ENV_FILE and re-run." >&2; exit 1
fi

# Refuse to clash with another nginx site that already serves this domain.
if [ ! -f /etc/nginx/sites-available/drivevault ] && grep -rqs "server_name[^;]*\b$DOMAIN\b" /etc/nginx/sites-enabled/ /etc/nginx/conf.d/; then
  echo "Another nginx site already uses $DOMAIN:" >&2; grep -rls "server_name[^;]*\b$DOMAIN\b" /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ >&2; exit 1
fi

say "Building images (first build takes several minutes)"
"${COMPOSE[@]}" build --pull

say "Starting DriveVault"
"${COMPOSE[@]}" up -d --remove-orphans --wait

say "Checking the app answers on 127.0.0.1:$PORT"
curl -fsS "http://127.0.0.1:$PORT/api/healthz" >/dev/null && echo "healthy"

SITE=/etc/nginx/sites-available/drivevault
if [ ! -f "$SITE" ]; then
  say "Adding the nginx site for $DOMAIN"
  sed "s/127.0.0.1:8480/127.0.0.1:$PORT/; s/drivevault.choicenetworks.ke/$DOMAIN/" deploy/vps/nginx-drivevault.conf | sudo tee "$SITE" >/dev/null
  sudo ln -sf "$SITE" /etc/nginx/sites-enabled/drivevault
  sudo nginx -t && sudo systemctl reload nginx
  if command -v certbot >/dev/null; then
    say "Requesting the HTTPS certificate"
    sudo certbot --nginx -d "$DOMAIN" --redirect --non-interactive --agree-tos --register-unsafely-without-email || \
      echo "certbot failed: run 'sudo certbot --nginx -d $DOMAIN --redirect' by hand." >&2
  else
    echo "certbot not found: install it (sudo apt install certbot python3-certbot-nginx) and run: sudo certbot --nginx -d $DOMAIN --redirect" >&2
  fi
fi

if ! crontab -l 2>/dev/null | grep "deploy/vps/backup.sh" >/dev/null; then
  say "Scheduling a daily database backup at 02:30 server time"
  (crontab -l 2>/dev/null; echo "30 2 * * * $REPO_DIR/deploy/vps/backup.sh >> $HOME/drivevault-backups/backup.log 2>&1") | crontab -
  mkdir -p "$HOME/drivevault-backups"
fi

say "Done: https://$DOMAIN"
if [ -n "${FIRST_INSTALL:-}" ]; then
  echo "First sign-in: $ADMIN_EMAIL with the temporary password stored as ADMIN_PASSWORD in"
  echo "  $ENV_FILE  (read it with: grep ADMIN_PASSWORD $ENV_FILE)"
  echo "You will be asked to choose a new password at first sign-in."
fi
