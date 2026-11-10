# AINETWORK Observatoire v0.7.8 — Dialogue vérifiable, pas de relances à l'identique

## Changements

- **Une objection, une révision** : si le vendeur maintient exactement sa décision et son argument, le Broker enregistre `repetition_stopped` et ne lance plus une troisième requête pratiquement identique. Un second tour commercial, réellement différent, reste possible si aucune offre n'est déposée.
- **Preuve des appels** : les phases vendeur et facilitateur enregistrent des empreintes `requestHash` et `responseHash` calculées sur les requêtes et les réponses envoyées/reçues. Les traces distinguent les appels effectifs des étapes d'affichage. Une empreinte identique n'est pas une preuve d'un cache ; elle signale un contenu identique.
- **Négociation plus concrète** : le second tour demande une prestation possible (mission entière ou essai sur un seul JSON) ou une question précise, au lieu de redemander de justifier le refus. Les faits vérifiés rappellent qu'aucun document client, champ supplémentaire ou montant négatif n'a été fourni dans le besoin initial.
- **Réparation ciblée** : si une contre-proposition comporte un prix hors bornes ou une réponse mal formée, le tour suivant transmet explicitement le champ invalide, le JSON précédent, la fourchette de prix et les actions permises. Une réponse invalide strictement identique arrête la boucle.
- **Intention vendeur** : une réponse JSON invalide strictement identique à la tentative précédente met fin aux répétitions non informatives tout en conservant l'erreur technique dans les traces.

Pas de victoire programmée, pas de vente forcée, pas de contrat créé sans sélection du BUYER. Les signatures expérimentales, les données, l'historique et les compteurs de tokens restent compatibles.

## Installation

```bash
cd ~/Dev/ainetwork-observatoire-v077
./stop.sh
cd ~/Dev/ainetwork-observatoire-v078
chmod +x *.sh
./install.sh
./start.sh
```

Interface : http://127.0.0.1:5173. Ollama local uniquement. L'installateur importe prioritairement les données de v0.7.7.

## Observer le nouveau dialogue

Lancer `validate-json`, 15 CR, « Comparer 3 BUYER ». Chercher `repetition_stopped`, `facilitator_menu`, `facilitator_inference`, `facilitator_retry` et `facilitator_choice`. Comparer les valeurs `requestHash` / `responseHash` des phases et les statistiques Ollama ; vérifier qu'aucune troisième relance identique n'est envoyée.

## Limite

Les appels ne sont pas garantis différents dans leur contenu de sortie : Qwen reste libre de répondre non. Le Broker limite les boucles inutiles, mais ne peut pas contraindre une négociation à réussir. Pas d'exécution ni de paiement déclenchés à la signature du laboratoire.


## v0.7.9 — Clarification persistante
- Dossier de mission borné par les champs explicitement demandés. La disponibilité d’un document et le délai restent inconnus.
- Questions résolubles : réponse sourcée du Broker, puis **nouvel appel Ollama** avec cette réponse. Deux clarifications factuelles maximum par vendeur.
- Question non résoluble : état `awaiting_clarification` persistant, interface de réponse humaine et reprise du vendeur sur le même appel d'offres via `/api/lab/answer`.
- La sélection des BUYER n’intervient qu’après clôture de toutes les clarifications en attente. Pas de contrat inventé.
- La reprise d'une expérience interrompue pendant une inférence reste à vérifier manuellement.
