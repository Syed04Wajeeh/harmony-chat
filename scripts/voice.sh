#!/usr/bin/env bash
# Installs or removes voice by editing .env; nothing changes until scripts/deploy.sh runs.
#
#   scripts/voice.sh on       # add the voice settings to .env
#   scripts/voice.sh off      # remove voice from .env (the secret stays, for next time)
#   scripts/voice.sh status   # what .env says
set -euo pipefail
cd "$(dirname "$0")/.."
env_file=${HARMONY_ENV_FILE:-.env}
[[ -f $env_file ]] || { echo "No $env_file here; set Harmony up first (README)." >&2; exit 1; }

value() { sed -n "s/^$1=//p" "$env_file" | tail -n 1; }
profiles() { value COMPOSE_PROFILES | tr ',' '\n' | { grep -vx 'voice' || true; } | { grep . || true; } | paste -sd, -; }
put() {
  local rest
  rest=$(grep -v "^$1=" "$env_file" || true)
  # Written in place so the file keeps its owner and permissions.
  printf '%s\n%s=%s\n' "$rest" "$1" "$2" > "$env_file"
}

case ${1:-} in
  on)
    address=$(value VOICE_ADDRESS)
    [[ -n $address ]] || address=$(tailscale ip -4 2>/dev/null | head -n 1) || true
    if [[ ! $address =~ ^100\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      echo "Could not find this server's Tailscale address. Is Tailscale running here?" >&2
      echo "You can set it yourself: add VOICE_ADDRESS=<the output of 'tailscale ip -4'> to $env_file." >&2
      exit 1
    fi
    put VOICE_ADDRESS "$address"
    [[ -n $(value LIVEKIT_API_SECRET) ]] || put LIVEKIT_API_SECRET "$(openssl rand -hex 32)"
    others=$(profiles)
    put COMPOSE_PROFILES "${others:+$others,}voice"
    port=$(value VOICE_PORT)
    echo "Voice is set to ON. Audio will use UDP port ${port:-7882} on $address (your tailnet only)."
    echo "Run scripts/deploy.sh to start it."
    ;;
  off)
    put COMPOSE_PROFILES "$(profiles)"
    echo "Voice is set to OFF. Run scripts/deploy.sh to remove it."
    ;;
  status)
    if value COMPOSE_PROFILES | tr ',' '\n' | grep -qx voice; then
      port=$(value VOICE_PORT)
      echo "on (UDP ${port:-7882} on $(value VOICE_ADDRESS))"
    else
      echo "off"
    fi
    ;;
  *)
    echo "Usage: scripts/voice.sh on|off|status" >&2
    exit 1
    ;;
esac
