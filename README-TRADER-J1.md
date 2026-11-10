# AINETWORK Trader v0.8.0 — J1.1 Collecteur MARKET

Lot autonome : ne modifie aucun fichier Observatoire v0.7.9.

## Installation

Depuis la racine du projet sur `feature/trader-v080`, copier les dossiers `trader/` et le fichier `tests/trader-market.test.mjs` de cette archive dans le projet. Ne pas remplacer le `.gitignore` existant : il exclut déjà `data/`.

## Tests (sans réseau)

```sh
node --test tests/trader-market.test.mjs
node --test tests/*.test.mjs
```

## Collecte réelle (nécessite un accès Internet)

```sh
node trader/collect-market.mjs NVDA 2026-01-01 2026-11-10
```

La sortie donne le nombre de séances, première/dernière date, hash du CSV brut, provenance et chemin du snapshot. Les snapshots sont enregistrés dans `data/trader/market/` (non versionnés).

**Limites :** Stooq peut limiter/refuser les téléchargements. Les données et leurs ajustements (splits/dividendes) ne sont pas garantis et ne sont **pas encore utilisables pour évaluer un rendement ajusté**. La qualité, la complétude (jours fériés, suspensions), les corrections historiques et les conditions de réutilisation doivent être vérifiées avant tout backtest scientifique. Aucune prévision, aucun agent LLM, aucune décision, aucun ordre réel dans ce lot.
