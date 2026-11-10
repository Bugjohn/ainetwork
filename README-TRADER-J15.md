# AINETWORK Trader J1.5 — Correctif Scientific Auditor

Correctif ciblé de l'auditeur J1.4 : évite une alerte haussière sur une phrase qui conclut explicitement à une tendance descendante. Les règles restent heuristiques et ne certifient pas l'ensemble des raisonnements. Les rapports J1.4 restent conservés : nouvelle sortie `*-audit-v1_1.json`, avec `auditVersion: 1.1.0`.

## Installation

Sur `feature/trader-v080`, à la racine du projet :

```sh
unzip -o ~/Downloads/ainetwork-trader-v080-j15.zip
node --test tests/*.test.mjs
node trader/audit-cli.mjs data/trader/research/NVDA-2026-11-10-0efbf1a6-ab9b-4319-8550-b627c2c83ded.json
```

Attendu : 118 tests réussis. Sur le dossier NVDA original, une alerte SMA infondée disparaît ; les autres alertes pertinentes restent. Les anciens audits ne sont pas modifiés.

## Périmètre

Modifie seulement `trader/scientific-auditor.mjs` et `tests/trader-auditor.test.mjs`. Ne modifie ni l'Observatoire, ni les prévisions originales.
