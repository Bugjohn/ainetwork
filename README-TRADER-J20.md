# AINETWORK J2.0 — Command Center (version d'observation)

## Périmètre réellement livré
- Nouveau `frontend-next/` Vue 3 / Vite, en parallèle du frontend original.
- API Node distincte sur `127.0.0.1:8790` : `GET /trader-api/overview` seulement.
- Vues : tableau de bord, communauté, Trader, passerelle vers Observatoire original.
- Lecture des archives `data/trader/market`, `research`, `audits` sans édition, déclenchement, ni transaction.
- Vue Observatoire à partir du `GET /api/state` existant, via proxy Vite.
- Actualisation par interrogation HTTP toutes les 15 secondes (pas encore SSE).
- Les composants Trader CLI sont identifiés comme `not_monitored` : aucune prétention de statut actif A2A.

## Installation macOS depuis la racine du projet
```bash
unzip -n ~/Downloads/ainetwork-trader-v080-j20.zip
node --test tests/trader-dashboard.test.mjs
node --test tests/*.test.mjs
cd frontend-next && npm install && cd ..
```

## Lancement (deux terminaux supplémentaires)
Pré-requis : Observatoire déjà démarré sur 8787 et Ollama si désiré.
Terminal A, racine projet :
```bash
node trader/dashboard-api.mjs
```
Terminal B, racine projet :
```bash
cd frontend-next
npm run dev
```
Ouvrir `http://127.0.0.1:5174`.

## Vérifications
```bash
curl -s http://127.0.0.1:8790/trader-api/overview | python3 -m json.tool | head -50
curl -I http://127.0.0.1:5174
```

## Limites connues
- Pas de commandes d'exécution ou de négociation ; endpoints en lecture seule.
- Trader n'est pas encore enregistré au Broker A2A : les identités sont *déclaratives*.
- Liste bornée à 100 fichiers par catégorie ; `data/` reste exclu de Git.
- L'API n'est liée qu'à la boucle locale. Ne pas exposer derrière un proxy public sans authentification.
- Les champs de version des audits historiques peuvent être absents. Les deux versions sont conservées.
- Les archives contiennent des traces brutes, mais l'API n'expose qu'une sélection de champs pour la supervision.
- L'actualisation est périodique, pas un suivi en direct d'exécutions.
- Frontend prototype : conventions de design et accessibilité à approfondir lors de J2.1.
