# AINETWORK Trader — J1.3

Ajout autonome, sans écrasement de l'Observatoire ni des modules MARKET J1.1/J1.2.

## Fonctionnalités
- Quality gate sur OHLCV, chronologie, fraîcheur et incertitude des ajustements/complétude.
- Métriques calculées sans LLM : clôture, SMA20, volumes, rendement cinq séances.
- ANALYST via Ollama, réponse JSON validée.
- SKEPTIC via Ollama, réponse JSON validée et désaccord légitime.
- Journal JSON immuable à l'écriture (`wx`) dans `data/trader/research`.
- Prévision de statut PROVISIONAL et évaluation PENDING ; pas de transaction.

## Installation
Sur branche `feature/trader-v080` depuis la racine du projet :
```bash
unzip -n ~/Downloads/ainetwork-trader-v080-j13.zip
node --test tests/*.test.mjs
```

## Lancement
Réutiliser le snapshot collecté de NVDA (chemin communiqué par MARKET) :
```bash
node trader/research-cli.mjs data/trader/market/NVDA-2026-01-01-2026-11-10-5153d1ed23d2.json qwen3:4b
```

### Précautions
- Le statut PROVISIONAL demeure : contrôles de marché non certifiés, ajustements non vérifiés.
- Les prompts sont résumés par SHA-256 dans la trace ; conserver leur version dans le code pour permettre les audits.
- Les réponses ne sont pas des recommandations d'investissement.
- `eval_count`, `prompt_eval_count` sont enregistrés si fournis par Ollama.
- Le snapshot JSON contient des cours de l'utilisateur et n'est pas joint au ZIP.
- Aucun agent n'est encore exposé sur le broker ou l'interface Vue : ce lot est un pilote CLI indépendant.
