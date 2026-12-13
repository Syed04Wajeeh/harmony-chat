#!/usr/bin/env bash
# Build and roll out the stack. nginx config is bind-mounted, so compose does not notice when
# it changes; restart the proxies only when deploy/nginx differs from the last deploy.
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d --build --remove-orphans

# Compose leaves the containers of a profile that was switched off running; voice must be gone.
if ! docker compose config --services | grep -qx livekit; then
  docker compose --profile voice rm --stop --force livekit
fi

state=.deploy-nginx.sha
current=$(cat deploy/nginx/* | sha256sum | cut -d' ' -f1)
if [[ ! -f $state || $(cat "$state") != "$current" ]]; then
  echo "nginx config changed, restarting proxies"
  docker compose restart nginx integrations
  echo "$current" > "$state"
fi

docker compose ps
