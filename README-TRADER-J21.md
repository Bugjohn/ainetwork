# AINETWORK J2.1 — Registre communautaire et parcours des missions

## Ce qui est livré
- Une projection **en lecture seule** de quatre identités Trader déclaratives (MARKET, ANALYST, SKEPTIC, SCIENTIFIC AUDITOR) ; elles ne sont **ni inscrites au Broker A2A** ni surveillées en temps réel.
- `GET /trader-api/community` retourne `agents` et `missions` sous un contrat versionné. Les missions sont **reconstituées des archives** de recherche/audit, pas des tâches orchestrées.
- Interface Command Center : vue Communauté avec fiches agents ; nouvelle vue Missions avec parcours MARKET → ANALYST → SKEPTIC → AUDITOR ; lien depuis la dernière expérience.
- Aucun timestamp d'étape n'est inventé ; seule la date de création d'expérience et les timestamps présents dans les audits sont utilisés.
- L'ancien endpoint `/trader-api/overview` est conservé sans rupture ; l'Observatoire reste intact.

## Installation dans la branche feature/trader-v080
```bash
cd ~/Dev/ainetwork-observatoire-v079
git branch --show-current
unzip -o ~/Downloads/ainetwork-trader-v080-j21.zip
node --test tests/trader-community.test.mjs
node --test tests/*.test.mjs
```

## Redémarrer seulement les deux processus J2.0
Le code backend est rechargé **au redémarrage** de `node trader/dashboard-api.mjs` (Ctrl+C dans son terminal puis relance depuis la racine du projet). Vite sur `5174` recharge normalement les changements frontend automatiquement ; sinon relance `npm run dev` depuis `frontend-next`.
```bash
node trader/dashboard-api.mjs
# dans un autre terminal
curl -s http://127.0.0.1:8790/trader-api/community | python3 -m json.tool | head -70
```
Puis ouvrir `http://127.0.0.1:5174` et consulter « Communauté » et « Missions ».

## Limites et prudence
- Ne pas prétendre que les missions archivées sont des missions A2A exécutées par un orchestrateur.
- Les statuts historiques Observatoire (`idle`, etc.) ne sont pas une preuve de surveillance Trader ; les composants Trader affichent `not_monitored`.
- Une date de création de prévision ne prouve pas l'heure exacte des étapes MARKET/ANALYST/SKEPTIC.
- Les compétences affichées sont déclaratives, non certifiées.
- L'API locale n'est pas authentifiée ; rester sur `127.0.0.1`, ne pas la publier.
- Frontend Vue vérifié syntaxiquement ; le rendu sur ton Mac reste à valider (captures/console).

## Tests
`node --test tests/*.test.mjs` : 125 tests passés dans la copie isolée de J2.0 + J2.1 + modules existants. Quatre tests nouveaux.
