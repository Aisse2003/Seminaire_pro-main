# Note pour le développeur backend

Le backend a été corrigé et complété pendant l'intégration du frontend. Ces changements sont à relire avant fusion.

## Avant de lancer

1. `npm install` : `nodemailer` a été ajouté.
2. Compléter `.env` avec les nouvelles variables de `.env.example`. `JWT_SECRET` est maintenant obligatoire.
3. Base neuve : `npx prisma migrate deploy`. Base existante créée avec `db push` : faire une sauvegarde, puis `npx prisma migrate resolve --applied 20261230100000_init` et `npx prisma migrate deploy`.

La seconde migration ajoute `messages.establishmentId` et `reviews.rejectedAt`, et rattache les anciens messages des hôtels à leur conversation. La troisième (`20261230160000_cahier_des_charges`) ajoute les galeries de photos, les certifications, la pièce jointe des demandes et le refus d'une demande. La quatrième (`20261230200000_remboursements_et_sessions`) ajoute la table `refunds` et `users.passwordChangedAt`.

## Sécurité

| Problème | Correction |
|---|---|
| Double réservation par demandes simultanées | Verrou sur la ligne de l'hôtel avant le contrôle de disponibilité (`availability.service.ts`) |
| Webhooks de paiement ouverts | Signature HMAC-SHA256 obligatoire (`webhook.middleware.ts`) |
| Données lisibles et modifiables entre clients | Contrôle d'appartenance partout, réponse 404 (`utils/access.ts`) |
| Un hôtel pouvait changer son abonnement ou valider sa fiche | `validate` ne garde que les champs déclarés dans le schéma Zod |
| `passwordHash` envoyé au navigateur | Champs renvoyés choisis explicitement |
| Clé JWT par défaut dans le code | Refus de démarrer sans clé, ou avec une clé faible en production |
| Messages d'un hôtel visibles par ses concurrents | Une conversation par hôtel, plus les messages adressés à tous |
| NINEA, registre de commerce et fiches non validées publics | Réservés à l'hôtel concerné |
| Erreurs internes affichées au client | Message générique, détail dans les journaux |

## Règles métier

- **Validation** : trois signatures dans l'ordre (logistique, finances, direction), et seule la troisième confirme. Si `approvalProcessActive` est faux, une seule signature de niveau 3 suffit. `ORG_LOGISTICS` peut signer le niveau 1.
- **Options** : annulées à l'expiration (contrôle toutes les 5 minutes), 72 heures au maximum. Une option expirée ne bloque plus la salle, même avant ce contrôle.
- **Dates bloquées** : respectées par les options et par la recherche.
- **Paiements** : statut et commission calculés sur le total reçu. Le taux de commission du premier paiement est conservé.
- **Facture définitive** : seulement après paiement complet.
- **Avis** : après la fin de l'événement, une fois par réservation.
- **Codes HTTP** : 400, 401, 403, 404 et 409 à la place de 500.
- **Références** : 8 caractères aléatoires, par exemple `RFQ-2026-7KQ2MXTB`.
- **Limite de requêtes** : 1 000 par quart d'heure et par adresse IP (`RATE_LIMIT_MAX`), avec des limites strictes sur la connexion et les mots de passe. Derrière Nginx, définir `TRUST_PROXY=1`.

## Nouvelles routes

| Route | Usage |
|---|---|
| `POST /auth/reset-password` | Nouveau mot de passe, depuis un lien de réinitialisation ou d'invitation |
| `GET /event-requests/received` | Demandes reçues par l'hôtel |
| `PUT` et `DELETE /establishments/meeting-rooms/:id`, `bedrooms/:id`, `packages/:id` | Modifier, supprimer |
| `GET /establishments/availability-blocks`, `DELETE .../:id` | Dates bloquées |
| `GET /reviews/pending` | Avis à modérer |
| `POST /notifications/read` | Tout marquer comme lu |
| `POST /uploads` | Image ou PDF, 5 Mo maximum. Avec `isPrivate: true`, le fichier est une pièce jointe protégée |
| `GET /uploads/documents/:ownerId/:name` | Pièce jointe, pour les participants à la demande |
| `POST /payments/refunds` | L'hôtel enregistre un remboursement, et la part conservée après une annulation |
| `GET /invoices/:reservationId/pdf` | Facture en PDF |

| `PUT` et `DELETE /event-requests/:id` | Modifier, envoyer ou supprimer un brouillon (`draft: true` à la création) |
| `POST /event-requests/:id/decline` | L'hôtel décline une demande |
| `/establishments/equipments`, `/establishments/catering-options` | Équipements et restauration |
| `GET` et `POST /establishments/users`, `DELETE .../:userId` | Équipe de l'hôtel |
| `GET /establishments/statistics` | Occupation, avis, annulations, commissions |
| `GET /admin/accounts`, `PUT /admin/organizations/:id/status`, `PUT /admin/hotels/:id/status` | Suspendre, fermer ou réactiver un compte |
| `PUT /admin/hotels/:id/subscription` | Formule d'abonnement |
| `GET` et `POST /admin/payouts` | Sommes à reverser aux établissements, envoi noté |
| `POST /admin/refunds/:id/sent` | Remboursement envoyé au client |
| `GET /payments/payouts` | Reversements vus par l'établissement |
| `GET /admin/reservations`, `GET` et `PUT /admin/team` | Suivi global, rôles de la plateforme |

`/invoices/:reservationId/pdf?type=` accepte aussi `BON_DE_RESERVATION`, `RECU_PAIEMENT` et `ATTESTATION_SERVICE_FAIT`.

`maintenance.service.ts` tourne toutes les 5 minutes : options expirées, relances, rappels, clôture des événements passés. Si l'API tourne en plusieurs exemplaires, ne le lancer que dans un seul.

`GET /establishments/search` accepte aussi `region`, `bedroomCount`, `equipment`, `minRating`, `participantCount`, `layoutType`, `maxRoomPrice`, `startDate` et `endDate`.

## Ce qui reste à faire

1. **Argent encaissé.** Tout paiement en ligne arrive sur le compte DEXPAY de la plateforme. `payout.service.ts` calcule la part de chaque établissement : reçu, moins remboursements, moins commission, moins ce qui est déjà envoyé. Elle est due après l'événement, ou après une annulation une fois le remboursement décidé. Les envois se font à la main, puis se notent dans Administration > Reversements. Les frais prélevés par DEXPAY ne sont pas comptés. Virement, chèque et paiement sur facture restent en attente : aucun écran ne permet de les confirmer.
2. **SMTP.** À configurer pour que les e-mails partent. L'envoi réel n'a pas été testé.
3. **Session d'un collaborateur retiré.** Son jeton reste valable jusqu'à son expiration, un jour au maximum.
4. **Anciennes pièces jointes.** Les nouvelles sont protégées, dans `DOCUMENT_DIR`. Celles envoyées avant restent ouvertes à toute personne qui connaît leur adresse. Les dossiers `uploads/` et `documents-prives/` sont à sauvegarder.
5. **Remboursements.** L'établissement décide du montant et la commission suit. Si l'argent est chez la plateforme (`byPlatform`), c'est elle qui l'envoie et le note (`sentAt`). L'envoi se fait à la main : la documentation de DEXPAY ne décrit pas d'appel de remboursement.
6. **Double authentification et SMS.** Prévus au cahier des charges, non réalisés.
7. **Stock de chambres.** Il est décompté par nuit, tous types confondus : la demande ne précise pas le type voulu.

Le détail par section est dans `CONFORMITE_CAHIER_DES_CHARGES.md`.

## Vérifications faites

- `npm test` : 28 tests, dont 7 nouveaux dans `tests/security.test.ts`.
- `tests/database.test.ts` : règles de réservation, de paiement et d'accès sur une vraie base. Ignoré sans `TEST_DATABASE_URL` (une base vide, réservée aux tests, déjà migrée).
- 96 contrôles par appels réels à l'API sur PostgreSQL 16, dont 10 options simultanées sur la même salle : une seule acceptée.
- Ces essais ont tourné avec Prisma 6.19 et son adaptateur `pg`. Le code compile avec la version 5.22 du projet, mais n'a pas été exécuté avec elle. Les migrations, générées par Prisma, ont été appliquées avec `psql`.
