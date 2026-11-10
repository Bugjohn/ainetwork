#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if [[ ! -s .agent-token.local || ! -d frontend/node_modules ]]; then
  echo 'Installation incomplète : lance ./install.sh.' >&2; exit 1
fi

for PORT in 8787 5173; do
  if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | grep -q LISTEN; then
    echo "ERREUR : le port $PORT est déjà occupé. Arrête l'ancienne version ou le service concerné." >&2
    lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >&2 || true
    exit 1
  fi
done

mkdir -p .run
export AGENT_INGEST_TOKEN="$(cat .agent-token.local)"
export OLLAMA_MODEL="${OLLAMA_MODEL:-qwen2.5:3b}"
export MISSION_TIMEOUT_MS="${MISSION_TIMEOUT_MS:-90000}"

node backend/server.mjs > .run/backend.log 2>&1 &
BACK_PID=$!
node frontend/node_modules/vite/bin/vite.js --config frontend/vite.config.js frontend --host 127.0.0.1 > .run/frontend.log 2>&1 &
FRONT_PID=$!
printf '%s\n' "$BACK_PID" > .run/backend.pid
printf '%s\n' "$FRONT_PID" > .run/frontend.pid
sleep 2
if ! kill -0 "$BACK_PID" 2>/dev/null || ! kill -0 "$FRONT_PID" 2>/dev/null; then
  echo 'Échec du démarrage. Logs : .run/backend.log et .run/frontend.log' >&2
  tail -20 .run/backend.log .run/frontend.log >&2 || true
  ./stop.sh || true
  exit 1
fi
echo 'AINETWORK v0.7.2 démarré.'
echo 'Interface : http://127.0.0.1:5173'
echo 'API       : http://127.0.0.1:8787'
echo 'Logs      : .run/backend.log et .run/frontend.log'
echo 'Arrêt     : ./stop.sh'
