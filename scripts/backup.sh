#!/usr/bin/env bash
# Save the database to backups/, while Harmony keeps running.
#   scripts/backup.sh            messages, people, settings: everything but the uploaded files
#   scripts/backup.sh --files    the uploaded files as well
# To go back to a backup: scripts/restore.sh (docs/upgrading.md).
set -euo pipefail
cd "$(dirname "$0")/.."

umask 077
mkdir -p backups
name=backups/harmony-$(date +%Y-%m-%d-%H%M%S)
trap 'rm -f "$name".*.partial' EXIT

docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "$name.dump.partial"
# A backup that cannot be read is worse than none, so look inside before calling it one.
docker compose exec -T postgres pg_restore --list < "$name.dump.partial" > /dev/null
mv "$name.dump.partial" "$name.dump"
echo "Saved $name.dump ($(du -h "$name.dump" | cut -f1))"

if [[ ${1:-} == --files ]]; then
  docker compose exec -T app1 tar -C /data/uploads -czf - . > "$name.files.tar.gz.partial"
  mv "$name.files.tar.gz.partial" "$name.files.tar.gz"
  echo "Saved $name.files.tar.gz ($(du -h "$name.files.tar.gz" | cut -f1))"
fi
