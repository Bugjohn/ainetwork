#!/usr/bin/env bash
set -euo pipefail
: "${AGENT_INGEST_TOKEN:?Définir AGENT_INGEST_TOKEN}"
curl -fsS http://127.0.0.1:8787/api/ingest \
  -H "X-Agent-Token: ${AGENT_INGEST_TOKEN}" \
  -H 'Content-Type: application/json' \
  --data '{"agentId":"agent-pilote","name":"Agent pilote","role":"Évaluation des compétences","status":"working","type":"agent.message","target":"broker","message":"Bonjour AINETWORK, je suis connecté au réseau !"}'
echo
