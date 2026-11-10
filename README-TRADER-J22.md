# AINETWORK J2.2 — Mission Engine et inventaire non destructif

## Ce que le lot apporte

- Moteur de missions **local CLI**, distinct du Broker A2A historique.
- Trois étapes persistantes et ordonnées : MARKET (contrôle d'un snapshot existant), RESEARCH (ANALYST puis SKEPTIC via Ollama), AUDITOR (contrôles déterministes).
- Un seul exécutant à la fois (`data/trader/missions/.execution-lock`). Un arrêt brutal peut laisser ce verrou en place : **ne pas le supprimer avant d'avoir inspecté la mission interrompue**.
- Journal horodaté et transitions persistées de manière atomique ; `REVIEW_REQUIRED` en cas d'erreur. **Aucune reprise automatique** des inférences, pour éviter un doublon silencieux.
- Interdiction d'une seconde mission sur le même snapshot exact (SHA-256 canonique).
- `GET /trader-api/mission-runs` (lecture seule, chemins locaux non exposés) ; Command Center → Missions → exécutions orchestrées.
- Pas de trading réel, pas de planificateur, pas de A2A réseau, pas de commande navigateur, pas de reprise automatique, pas encore de collecte automatique à chaque mission.

## Installation

Sur la branche `feature/trader-v080`, depuis la racine :

```sh
unzip -o ~/Downloads/ainetwork-trader-v080-j22.zip
node --test tests/*.test.mjs
```

Arrêter puis relancer uniquement l'API Trader sur le port 8790, en gardant l'Observatoire sur 8787. Vite 5174 actualise normalement le frontend.

## Exécution réelle depuis la console (2 étapes explicites)

Créer une mission depuis le snapshot existant :

```sh
node trader/mission-cli.mjs create data/trader/market/NVDA-2026-01-01-2026-11-10-5153d1ed23d2.json qwen3:4b
```

Copier l'`id` retourné, puis exécuter :

```sh
node trader/mission-cli.mjs run <ID_DE_LA_MISSION>
node trader/mission-cli.mjs list
```

`run` réalise de vrais appels à Ollama ; le programme peut fonctionner un certain temps. Le résultat doit se trouver dans `data/trader/{missions,research,audits}/` ; les données locales restent exclues de Git. **Le nouveau workflow crée une nouvelle expérience indépendante : il ne réécrit jamais la prévision précédente.** Il s'agit toujours d'une prévision exploratoire PROVISIONAL.

Afficher la supervision :

```sh
curl -s http://127.0.0.1:8790/trader-api/mission-runs | python3 -m json.tool | head -80
```

## Règles de reprise et de verrouillage

Une mission `REVIEW_REQUIRED` ne peut pas être réexécutée. Le verrou est supprimé en cas d'exception JavaScript capturée, mais peut subsister après arrêt brutal (SIGKILL, coupure du Mac). Après une coupure, **ne relancez pas une nouvelle mission sans inspection** de `data/trader/missions/*.json` et du verrou `.execution-lock`. Toute reprise/réconciliation nécessite une étape de développement supplémentaire ; ne pas retirer le verrou puis relancer à l'aveugle.

## Inventaire initial des agents

- **Observatoire** : garder tous les identifiants historiques (BUYER, SELLER, variantes, Broker, Junior, Analyste 01) et leurs anciennes traces. Leur affichage dans `/api/state` n'implique pas qu'ils soient disponibles pour une mission Trader.
- **Trader** : `trader-market`, `trader-analyst`, `trader-skeptic` sont les capacités invoquées par le CLI ; `trader-auditor` est un **service déterministe** et non un agent conversationnel autonome.
- **Orchestrateur Trader J2.2** : service CLI de séquencement, distinct du Broker historique ; **pas un agent LLM** et **pas un noeud A2A enregistré**.
- **Nettoyage différé** : aucun retrait / renommage du registre historique. Pour J2.3, relever les identifiants et leurs dépendances dans les tests, journaux, contrats, crédits et historiques avant d'archiver les variantes expérimentales.

## Critères d'acceptation

- 131 tests réussis au total dans la copie de référence (125 précédents + 6 nouveaux).
- Mission `PENDING` puis `COMPLETED` ou `REVIEW_REQUIRED` ; étapes horodatées, audit versionné et stockage sans écrasement.
- Le Command Center doit montrer les **missions réellement exécutées** séparément des anciennes projections historiques.
