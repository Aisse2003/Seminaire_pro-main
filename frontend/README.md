# SeminairePro, frontend

Interface web en React, TypeScript et Vite, reliée à l'API du dossier parent.

## Démarrer

Il faut Node.js 20.19 ou plus récent (ou 22.12 et plus), et PostgreSQL.

**1. Le backend**, depuis le dossier parent :

```bash
npm install
copy .env.example .env
npx prisma generate
npx prisma migrate deploy
npm run dev
```

Adaptez `DATABASE_URL` dans `.env` à votre mot de passe PostgreSQL. `migrate deploy` crée les tables.

**Si votre base existe déjà** (créée avec `prisma db push`), indiquez d'abord que la première migration est faite, puis appliquez la suivante :

```bash
npx prisma migrate resolve --applied 20261230100000_init
npx prisma migrate deploy
```

**Si vous aviez déjà un fichier `.env`**, ajoutez-y les nouvelles variables de `.env.example`, surtout `PAYMENT_SIMULATION_SECRET`. Lancez aussi `npx prisma migrate deploy`.

**2. Le frontend**, dans un second terminal, depuis ce dossier :

```bash
npm install
npm run dev
```

Ouvrez http://localhost:5173. Si l'API n'est pas sur `http://localhost:5000/api/v1`, copiez `.env.example` en `.env` et changez `VITE_API_URL`.

## Données de démonstration

Sur une base de développement vide, backend démarré :

```bash
npm run demo
```

| Compte | Espace |
|---|---|
| `organisation@demo.sn` | Organisation |
| `hotel1@demo.sn` à `hotel4@demo.sn` | Établissement |
| `admin@demo.sn` | Administration, après l'étape ci-dessous |

Mot de passe : `Demo2026`

L'API ne permet pas de créer un administrateur. Depuis le dossier parent, lancez `npx prisma studio`, ouvrez la table `User`, passez le `globalRole` de `admin@demo.sn` à `SUPER_ADMIN` et enregistrez. Connectez-vous ensuite avec ce compte et validez les établissements : ils apparaissent alors dans la recherche.

## Paiement en ligne

Le paiement passe par DEXPAY (Wave, Orange Money, Free Money, carte). Avec des clés de test dans `.env` (`DEXPAY_...`), « Lancer le paiement » ouvre la page de test de DEXPAY : validez ou refusez, rien n'est débité. DEXPAY refuse les adresses locales. Sur votre ordinateur, mettez `https://example.com` dans `DEXPAY_RETURN_URL` et `DEXPAY_WEBHOOK_URL`, puis revenez vous-même sur la réservation et cliquez sur « Vérifier les paiements ».

## Simuler un paiement sans DEXPAY

Sans clés dans `.env`, aucun opérateur n'est contacté.

Lancez un paiement dans l'interface, copiez sa référence `PAY-...`, puis depuis le dossier parent :

```bash
npm run payer -- PAY-2026-XXXXXXXX
```

Cliquez ensuite sur « Vérifier les paiements ».

## E-mails

Sans serveur SMTP dans `.env`, les e-mails (mot de passe oublié, invitations) s'affichent dans le terminal du backend. Le lien d'invitation d'un collaborateur s'affiche aussi à l'écran, sauf en production.

## Organisation du code

| Dossier | Contenu |
|---|---|
| `src/App.tsx` | Toutes les routes |
| `src/lib/api.ts` | Appels à l'API : `api()` pour écrire, `useApi()` pour lire, `useRefresh()` pour recharger |
| `src/lib/permissions.ts` | Droits par rôle, copiés des routes du backend. À mettre à jour avec elles |
| `src/lib/session.ts` | Jeton et utilisateur connecté |
| `src/lib/format.ts` | Montants, dates et libellés français des statuts |
| `src/components/ui.tsx` | `Form`, `Field`, `Load`, `Modal`, `Badge` |
| `src/components/SeatPlan.tsx` | Plan de salle dessiné selon la disposition et la capacité |
| `src/pages/` | Écrans : `public`, `org`, `hotel`, `admin`, `shared` |
| `public/photos/` | Photos Unsplash, sources dans `CREDITS.txt`. Pour en changer une, remplacez le fichier en gardant son nom |
| `src/styles.css` | Couleurs et mise en page, variables en haut du fichier |

## Mise en ligne

`npm run build` crée le dossier `dist/`. Définissez `VITE_API_URL` avant la compilation, et configurez le serveur pour renvoyer `index.html` sur toutes les adresses (`try_files $uri /index.html;` avec Nginx).
