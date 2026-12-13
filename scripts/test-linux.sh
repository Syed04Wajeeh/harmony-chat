#!/usr/bin/env bash
# Runs test commands on a copy of this working tree in a Linux container, for machines where the
# integration tests cannot reach Docker directly (Windows with Docker Engine inside WSL).
#
#   wsl -d Ubuntu -u root -- bash scripts/test-linux.sh                     # integration tests
#   wsl -d Ubuntu -u root -- bash scripts/test-linux.sh 'pnpm test:unit'    # anything else
#
# The container gets the Docker socket, so only run code you trust. Uncommitted files are included.
set -euo pipefail
cd "$(dirname "$0")/.."

command=${1:-pnpm test:integration}
# Same path inside and outside, so files that a test mounts into its own containers resolve.
work=${HARMONY_TEST_DIR:-/var/tmp/harmony-test}
mkdir -p "$work/repo"

# Replace the sources but keep node_modules, which makes the second run fast.
find "$work/repo" -mindepth 1 -name node_modules -prune -o -type f -print0 | xargs -0 -r rm -f
git -c safe.directory='*' ls-files -z --cached --others --exclude-standard |
  while IFS= read -r -d '' file; do [ -e "$file" ] && printf '%s\0' "$file"; done |
  tar --null -T - -cf - | tar -xf - -C "$work/repo"

docker run --rm --network host \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$work:$work" -w "$work/repo" \
  -e CI=1 -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 -e npm_config_store_dir="$work/store" \
  node:24-bookworm bash -c "corepack enable && pnpm install --frozen-lockfile --reporter=silent && $command"
