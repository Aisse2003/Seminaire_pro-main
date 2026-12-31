# Conformité au cahier des charges

État au 30 décembre 2026, comparé à `cahier_des_charges.md` (version 1.0).

## Version minimale viable (section 19)

| N° | Fonction | État | Remarque |
|---|---|---|---|
| 1 | Inscription des organisations | Fait | Sans confirmation de l'e-mail ou du téléphone |
| 2 | Inscription et validation des hôtels | Fait | Documents légaux et coordonnées bancaires non demandés |
| 3 | Salles, chambres et forfaits | Fait | |
| 4 | Calendrier des disponibilités | Partiel | Salles et stock de chambres gérés par date. Le stock est décompté tous types de chambres confondus |
| 5 | Recherche multicritère | Partiel | Région, ville, dates, participants, disposition, chambres, prix de la salle, standing, équipement, note, carte. Pas de critère accessibilité ni parking |
| 6 | Fiches détaillées | Fait | Sans vidéo |
| 7 | Demande et réponse de devis | Fait | Brouillon, pièce jointe, relance, refus motivé |
| 8 | Comparaison des offres | Fait | Sans la distance. Export CSV (s'ouvre dans Excel) et impression en PDF |
| 9 | Réservation et statuts | Fait | |
| 10 | Devis et factures | Fait | Facture en PDF. Devis à l'écran |
| 11 | Notifications par courriel et dans l'application | Partiel | Dans l'application : fait. E-mails programmés, mais il faut un serveur SMTP |
| 12 | Tableaux de bord | Fait | |
| 13 | Administration générale | Fait | |

## Autres sections

| Section | Fait | Reste à faire |
|---|---|---|
| 5. Rôles | Les 17 rôles existent, avec leurs droits | |
| 6.1 Compte organisation | Équipe, rôles, circuit de validation, mot de passe oublié | Confirmation de l'e-mail ou du téléphone, fermeture du compte par l'organisation elle-même |
| 6.7 Validation | Trois niveaux, chaque action datée. La demande de modification part dans la messagerie | Modifier directement une réservation existante |
| 6.8 Tableau de bord | Dépenses par période, établissement et type d'événement | |
| 7.2 à 7.6 Offre de l'hôtel | Galerie, certifications, photos des salles, équipements, restauration, forfaits | Vidéo, photos des chambres |
| 7.7 Calendrier | Blocage de dates, options, pas de double réservation des salles | Tarif saisonnier, synchronisation PMS |
| 7.8 et 7.9 Suivi de l'hôtel | Devis, remise, commissions, occupation des salles, annulations, avis | Occupation des chambres |
| 8. Administration | Validation, suspension et fermeture des comptes, abonnements, équipe, réservations, avis, commissions, journal, exports | Réclamations et litiges, annonces, promotions, mise en avant |
| 9. Notifications | Relance 24 h avant l'échéance, rappel 3 jours avant l'événement, demande d'avis | SMS et WhatsApp |
| 11. Carte | Carte, recherche par rayon, itinéraire | Points d'intérêt à proximité |
| 12.1 Paiement | Wave, Orange Money, Free Money et carte par DEXPAY | Remboursements et reversements aux établissements : calculés et suivis, envoyés à la main |
| 12.2 Documents | Bon de réservation, factures, reçu, attestation de service fait, chacun avec numéro et date | Contrat, bon de commande |
| 13. Modèle économique | Commission selon la formule d'abonnement | Paiement des abonnements, limites propres à chaque formule |
| 14. Règles de gestion | Réservation des salles et des chambres, isolation des données, expiration des options, avis après l'événement | Règle 8 : les conditions d'annulation sont affichées, sans case d'acceptation |
| 16. Sécurité | Argon2, droits par rôle, journal, déconnexion après 30 minutes sans activité | Double authentification, HTTPS au déploiement, déclaration à la CDP |
| 17. Disponibilité | Verrouillage des réservations de salles | Sauvegardes et supervision, à mettre en place sur le serveur |
| 18. Rapports | Exports CSV des comptes, réservations, commissions et dépenses | Fichiers .xlsx, rapports PDF |

## Ce qui dépend d'Ataaba Entreprise

1. Le compte marchand DEXPAY qui encaisse, et les coordonnées de paiement de chaque établissement.
2. Un serveur d'envoi d'e-mails, et un fournisseur de SMS si besoin.
3. L'hébergement, le nom de domaine et le certificat HTTPS.
4. La déclaration à la CDP.
