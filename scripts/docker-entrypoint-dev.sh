#!/bin/sh
set -eu

cd /app

# Drop a stale node_modules layout left by an older dependency manager.
if [ ! -f node_modules/.modules.yaml ] && [ -n "$(ls -A node_modules 2>/dev/null || true)" ]; then
  find node_modules -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
fi

deps_hash="$(cat package.json pnpm-lock.yaml | sha256sum | cut -d' ' -f1)"
if [ ! -f node_modules/.archboard-deps-hash ] || [ "$(cat node_modules/.archboard-deps-hash)" != "$deps_hash" ]; then
  echo "Installing dependencies with pnpm..."
  pnpm install --frozen-lockfile --store-dir /home/node/.cache/pnpm/store
  printf '%s\n' "$deps_hash" > node_modules/.archboard-deps-hash
fi

exec "$@"
