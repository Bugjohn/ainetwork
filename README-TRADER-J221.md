# AINETWORK Trader — J2.2.1 : robustesse des raisonnements

Patch additif à appliquer sur J2.2. Pas de modification du Broker ni de l'Observatoire.

## Modifications

- `scientific-auditor.mjs` version 1.2.0 : détection ciblée de relations SMA20 inversées et descriptions de volumes incompatibles avec le ratio volume/moyenne20 (seuils explicites 1,2× et 0,8×). Les anomalies factuelles nouvelles sont de sévérité `error`.
- Les deux agents sont contrôlés symétriquement, y compris l'hypothèse alternative de SKEPTIC.
- Audits de version 1.2 archivés dans des fichiers `*-audit-v1_2.json` sans remplacement des audits antérieurs.
- `research-comparison.mjs` : comparaison descriptive de deux analyses sur le même snapshot. Identité de direction, rendement, confiance et similarité lexicale Jaccard. Pas d'inférence sur indépendance, compétence ou futur.
- `compare-cli.mjs` : commande d'archivage non-écrasante.

## Installation

À la racine du projet sur `feature/trader-v080` :

```sh
unzip -o ~/Downloads/ainetwork-trader-v080-j221.zip
node --test tests/*.test.mjs
```

141 tests attendus (131 précédents + 10 nouveaux). Les 131 anciens restent présents; un test historique est adapté pour refléter la version 1.2 de l'auditeur.

## Audit de la deuxième recherche NVDA (sans Ollama)

```sh
node trader/audit-cli.mjs data/trader/research/NVDA-2026-11-10-1c8d5cf9-fdbf-46ec-92b5-91b66bf998d2.json
```

## Comparaison des deux expériences (sans Ollama)

```sh
node trader/compare-cli.mjs \
  data/trader/research/NVDA-2026-11-10-0efbf1a6-ab9b-4319-8550-b627c2c83ded.json \
  data/trader/research/NVDA-2026-11-10-1c8d5cf9-fdbf-46ec-92b5-91b66bf998d2.json
```

## Limites importantes

- Les expressions non reconnues ne sont pas certifiées; les règles lexicales peuvent laisser passer des erreurs ou produire des alertes discutables.
- Le contrôle de volumes est relatif à la moyenne 20 séances, et non une interprétation générale de la liquidité.
- Le fichier de recherche demeure intact; le moteur n'exécute pas une mission terminée une seconde fois.
- Les nouvelles analyses restent `PROVISIONAL` tant que la qualité MARKET n'est pas validée.
- Cette version n'ajoute pas de revue humaine automatisée ni d'autonomie de portefeuille.
