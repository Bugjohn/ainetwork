# MARKET J1.2 — Fournisseur alternatif Yahoo Chart

Stooq répond parfois 403. Cette mise à jour ajoute un fournisseur optionnel Yahoo Chart, sélectionné par défaut dans la CLI, sans enlever Stooq.

Installation : depuis la racine du projet, extraire le ZIP (écrase uniquement `trader/collect-market.mjs`, ajoute `trader/yahoo-market.mjs` et `tests/trader-yahoo.test.mjs`). Vérifier le contenu et le statut Git avant d'ajouter au commit.

Test : `node --test tests/*.test.mjs`

Collecte Yahoo : `node trader/collect-market.mjs NVDA 2026-01-01 2026-11-10 yahoo`

Collecte Stooq : `node trader/collect-market.mjs NVDA 2026-01-01 2026-11-10 stooq`

Les cours ne sont pas encore validés pour les splits/dividendes ; Yahoo Chart est un endpoint public non contractuel et peut répondre 401, 403 ou 429. Ne pas exploiter ces données pour des stratégies réelles sans vérification indépendante de la licence, des ajustements et de la qualité.
