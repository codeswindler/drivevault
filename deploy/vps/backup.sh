#!/usr/bin/env bash
# Daily MySQL backup for DriveVault: both databases (loan ledger and notification jobs),
# compressed, kept for 14 days in ~/drivevault-backups. Copy them off the server too
# (for example with rclone to cloud storage): a backup on the same disk does not survive
# losing the server.
#
# Restore (stops nothing else):  gunzip -c FILE.sql.gz | docker compose --env-file deploy/vps/.env.production \
#   -f docker-compose.prod.yml exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD"'
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${BACKUP_DIR:-$HOME/drivevault-backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p "$OUT"; umask 077
FILE="$OUT/drivevault-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
docker compose --env-file "$REPO_DIR/deploy/vps/.env.production" -f "$REPO_DIR/docker-compose.prod.yml" exec -T mysql \
  sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers --set-gtid-purged=OFF --databases drivevault notifications' \
  | gzip > "$FILE.part"
mv "$FILE.part" "$FILE"
find "$OUT" -name 'drivevault-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date -u +%FT%TZ) backup ok: $(basename "$FILE") ($(du -h "$FILE" | cut -f1))"
