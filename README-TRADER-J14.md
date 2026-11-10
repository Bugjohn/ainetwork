# AINETWORK Trader v0.8.0 — J1.4 Scientific Auditor

Ajout **strictement additif**. Ne remplace aucun code J1.3, ne modifie aucune prévision et n'appelle pas Ollama.

## Installation

Sur `feature/trader-v080`, depuis le projet :

```bash
unzip -n ~/Downloads/ainetwork-trader-v080-j14.zip
node --test tests/trader-auditor.test.mjs
node --test tests/*.test.mjs
```

## Audit de la première recherche NVDA

```bash
node trader/audit-cli.mjs data/trader/research/NVDA-2026-11-10-0efbf1a6-ab9b-4319-8550-b627c2c83ded.json
```

Le résultat reste indépendant dans `data/trader/audits/` (déjà ignoré par Git). En cas de nouvel audit du même contenu, `EEXIST` protège contre les duplications ou écrasements ; nous ne modifions jamais la prévision originale.

## Limites

Contrôles *ciblés*, par motifs textuels ; un texte sans alerte n'est pas certifié. Les formulations variées peuvent contourner les motifs. Le SMA20 n'indique pas à lui seul la direction future. Ne pas confondre une probabilité déclarée et une probabilité calibrée. Les données de marché J1.2 restent `PROVISIONAL`.
