#!/usr/bin/env bash
# Put the database back as it was in a backup. Everything written since then is lost, so the
# current database is saved first. Harmony is stopped afterwards: run scripts/deploy.sh to start it.
#   scripts/restore.sh backups/harmony-2026-12-13-101500.dump
set -euo pipefail
cd "$(dirname "$0")/.."

file=${1:?usage: scripts/restore.sh backups/<name>.dump}
[[ -f $file ]] || { echo "There is no file $file" >&2; exit 1; }
docker compose exec -T postgres pg_restore --list < "$file" > /dev/null

echo "This replaces the whole database with $file."
echo "Messages and settings from after that backup will be gone."
read -rp 'Type "restore" to go on: ' answer
[[ $answer == restore ]] || { echo "Nothing was changed."; exit 1; }

scripts/backup.sh
docker compose stop app1 app2 worker
docker compose exec -T postgres sh -c '
  dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose exec -T postgres sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error' < "$file"
echo "Restored. Check out the version you want to run, then run scripts/deploy.sh."
