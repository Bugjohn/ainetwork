#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

echo '=== Installation AINETWORK Observatoire v0.7.9 ==='

if ! command -v node >/dev/null 2>&1; then
  echo 'ERREUR : Node.js est absent. Installer Node.js 20+ puis relancer.' >&2; exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if (( NODE_MAJOR < 20 )); then
  echo "ERREUR : Node.js 20+ requis (actuel : $(node -v))." >&2; exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo 'ERREUR : npm est absent.' >&2; exit 1
fi
if ! command -v curl >/dev/null 2>&1; then
  echo 'ERREUR : curl est absent.' >&2; exit 1
fi

echo "Node : $(node -v) | npm : $(npm -v)"

if ! curl -fsS --max-time 5 http://127.0.0.1:11434/api/tags >/dev/null; then
  echo 'ERREUR : Ollama ne répond pas sur http://127.0.0.1:11434.' >&2
  echo 'Lancer Ollama sur le Mac, puis relancer ./install.sh.' >&2
  exit 1
fi
MODEL="${OLLAMA_MODEL:-qwen2.5:3b}"
if ! curl -fsS --max-time 10 http://127.0.0.1:11434/api/tags | node -e '
let raw="";process.stdin.on("data",x=>raw+=x).on("end",()=>{try{const models=JSON.parse(raw).models||[];process.exit(models.some(x=>x.name===process.argv[1])?0:1)}catch{process.exit(2)}})' "$MODEL"; then
  echo "ERREUR : Modèle Ollama '$MODEL' introuvable. Lance : ollama pull $MODEL" >&2
  exit 1
fi
echo "Ollama : OK | Modèle : $MODEL"

mkdir -p data .run
if [[ ! -f data/events.ndjson ]]; then
  for OLD in "$HOME/Dev/ainetwork-observatoire-v078/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v077/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v075/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v074/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v073/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v072/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v071/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v070/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v068/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v067/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v066/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v065/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v064/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v062/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v063/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v061/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v06/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v051/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v05/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v04/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v032/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v031/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v03/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v021/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v02/data/events.ndjson" "$HOME/Dev/ainetwork-observatoire-v0/data/events.ndjson"; do
    if [[ -f "$OLD" ]]; then
      cp "$OLD" data/events.ndjson
      echo "Historique importé depuis $OLD (original conservé)."
      break
    fi
  done
fi

# Reprendre le marché v0.3 (portefeuilles, séquestres, contrats) sans écraser de données locales.
if [[ ! -e data/market.json ]]; then
  for OLD in "$HOME/Dev/ainetwork-observatoire-v078/data/market.json" "$HOME/Dev/ainetwork-observatoire-v077/data/market.json" "$HOME/Dev/ainetwork-observatoire-v075/data/market.json" "$HOME/Dev/ainetwork-observatoire-v074/data/market.json" "$HOME/Dev/ainetwork-observatoire-v073/data/market.json" "$HOME/Dev/ainetwork-observatoire-v072/data/market.json" "$HOME/Dev/ainetwork-observatoire-v071/data/market.json" "$HOME/Dev/ainetwork-observatoire-v070/data/market.json" "$HOME/Dev/ainetwork-observatoire-v068/data/market.json" "$HOME/Dev/ainetwork-observatoire-v067/data/market.json" "$HOME/Dev/ainetwork-observatoire-v066/data/market.json" "$HOME/Dev/ainetwork-observatoire-v065/data/market.json" "$HOME/Dev/ainetwork-observatoire-v064/data/market.json" "$HOME/Dev/ainetwork-observatoire-v062/data/market.json" "$HOME/Dev/ainetwork-observatoire-v063/data/market.json" "$HOME/Dev/ainetwork-observatoire-v061/data/market.json" "$HOME/Dev/ainetwork-observatoire-v06/data/market.json" "$HOME/Dev/ainetwork-observatoire-v051/data/market.json" "$HOME/Dev/ainetwork-observatoire-v05/data/market.json" "$HOME/Dev/ainetwork-observatoire-v04/data/market.json" "$HOME/Dev/ainetwork-observatoire-v032/data/market.json" "$HOME/Dev/ainetwork-observatoire-v031/data/market.json" "$HOME/Dev/ainetwork-observatoire-v03/data/market.json"; do
    if [[ -f "$OLD" ]]; then
      cp "$OLD" data/market.json
      chmod 600 data/market.json
      echo "Marché importé depuis $OLD (contrats, soldes et séquestres conservés)."
      break
    fi
  done
fi
if [[ ! -e data/trust.json ]]; then
  for OLD in "$HOME/Dev/ainetwork-observatoire-v078/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v077/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v075/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v074/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v073/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v072/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v071/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v070/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v068/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v067/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v066/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v065/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v064/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v062/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v063/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v061/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v06/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v051/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v05/data/trust.json" "$HOME/Dev/ainetwork-observatoire-v04/data/trust.json"; do
    if [[ -f "$OLD" ]]; then
      cp "$OLD" data/trust.json
      chmod 600 data/trust.json
      echo "Compétences, épreuves et négociations importées depuis $OLD."
      break
    fi
  done
fi
if [[ ! -e data/lab.json ]]; then
  for OLD in "$HOME/Dev/ainetwork-observatoire-v078/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v077/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v075/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v074/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v073/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v072/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v071/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v070/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v068/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v067/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v066/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v065/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v064/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v062/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v063/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v061/data/lab.json" "$HOME/Dev/ainetwork-observatoire-v06/data/lab.json"; do
    if [[ -f "$OLD" ]]; then
      cp "$OLD" data/lab.json
      chmod 600 data/lab.json
      echo 'Laboratoire importé (expériences et justifications conservées).'
      break
    fi
  done
fi
if [[ ! -s .agent-token.local ]]; then
  for OLD in "$HOME/Dev/ainetwork-observatoire-v078/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v077/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v075/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v074/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v073/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v072/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v071/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v070/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v068/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v067/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v066/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v065/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v064/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v062/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v063/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v061/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v06/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v051/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v05/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v04/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v032/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v031/.agent-token.local" "$HOME/Dev/ainetwork-observatoire-v03/.agent-token.local"; do
    if [[ -s "$OLD" ]]; then
      cp "$OLD" .agent-token.local
      chmod 600 .agent-token.local
      echo 'Jeton local précédent réutilisé.'
      break
    fi
  done
fi
if [[ ! -s .agent-token.local ]]; then
  if ! command -v openssl >/dev/null 2>&1; then
    echo 'ERREUR : openssl est requis pour créer un jeton local.' >&2; exit 1
  fi
  umask 077
  openssl rand -hex 24 > .agent-token.local
  echo 'Jeton API local créé (.agent-token.local).'
else
  echo 'Jeton API local conservé.'
fi

printf 'Installation des dépendances Vue/Vite…\n'
if [[ -f frontend/package-lock.json ]]; then
  (cd frontend && npm ci)
else
  (cd frontend && npm install)
fi

chmod 600 .agent-token.local
chmod +x "$ROOT/start.sh" "$ROOT/stop.sh"
echo
printf 'Installation terminée.\nLancer : ./start.sh\nArrêter : ./stop.sh\n'
