#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"
for SERVICE in frontend backend; do
  PIDFILE=".run/$SERVICE.pid"
  if [[ -f "$PIDFILE" ]]; then
    PID="$(cat "$PIDFILE")"
    if [[ "$PID" =~ ^[0-9]+$ ]] && kill -0 "$PID" 2>/dev/null; then
      # Only stop processes belonging to this installation.
      COMMAND="$(ps -p "$PID" -o command= 2>/dev/null || true)"
      case "$SERVICE:$COMMAND" in
        backend:*backend/server.mjs*|frontend:*vite/bin/vite.js*)
          pkill -TERM -P "$PID" 2>/dev/null || true
          kill "$PID" 2>/dev/null || true
          echo "$SERVICE arrêté (PID $PID)";;
        *) echo "$SERVICE : PID $PID réutilisé, arrêt ignoré.";;
      esac
    fi
    rm -f "$PIDFILE"
  fi
done
