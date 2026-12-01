#!/bin/sh
# Builds the Station and (re)starts the local server at http://localhost:8787/station.
# wrangler dev keeps an old file list after a rebuild, so it is always restarted.
# Usage: npm run preview   (PORT=8790 npm run preview for another port)
set -e
PORT=${PORT:-8787}
[ -f .dev.vars ] || cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply DB --local > /dev/null 2>&1 || true
npx vite build --mode development 2>&1 | grep -E 'built in|error|Error' || true
pkill -f "wrangler dev --port $PORT" 2>/dev/null || true
sleep 1
# Workers AI only runs on Cloudflare and needs a login even locally, so the preview
# goes without it (hooks just aren't read off covers on this computer).
grep -v '"ai":' wrangler.jsonc > wrangler.dev.jsonc
nohup npx wrangler dev -c wrangler.dev.jsonc --port $PORT > /dev/null 2>&1 &
for i in $(seq 1 90); do
  curl -s -o /dev/null localhost:$PORT/login && { echo "preview: http://localhost:$PORT/station"; exit 0; }
  sleep 1
done
echo "preview: server did not start" && exit 1
