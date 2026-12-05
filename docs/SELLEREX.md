# Sellerex (sellerex.vendza.store)

Même dépôt, même serveur, même Supabase que Vendza. Deux parties :
1. **Fournisseurs POD** : un vendeur à l'identité vérifiée connecte un fournisseur d'impression à la demande (Dprinting en premier).
2. **Inscription grossiste** : une demande, vérifiée à la main par un admin avant activation.

## État
Fondation seulement, **éteinte par défaut** (`SELLEREX_ENABLED` ≠ `true` : les routes `/api/sellerex/*` répondent 404 sauf `/config`, le front affiche « bientôt »).

| Élément | Fichier |
|---|---|
| Logique pure + tests (validation, chiffrement AES-256-GCM, débit) | `server/sellerexCore.ts`, `tests/sellerex.test.ts` |
| Routes + en-têtes de sécurité du sous-domaine | `server/sellerexRoutes.ts` |
| Interface adaptateur POD, registre, squelette Dprinting | `server/pod/*` |
| Migration (NON appliquée) | `supabase/migrations/20261030_sellerex_foundation.sql` |
| Front (chunk séparé, chargé seulement sur `sellerex.*`) | `src/sellerex/*`, `src/lib/host.ts`, `src/main.tsx` |

Essai en local : `SELLEREX_ENABLED=true npm run dev`, puis `http://localhost:3000/?sellerex=1`.

## Pour l'ouvrir
1. Appliquer la migration sur Supabase.
2. Définir `SELLEREX_ENCRYPTION_KEY` sur Render (`openssl rand -base64 32`) puis `SELLEREX_ENABLED=true`.
3. Ajouter `https://sellerex.vendza.store/**` aux URLs de redirection autorisées de Supabase Auth.
4. Valider les demandes grossistes : définir `SELLEREX_ADMIN_EMAILS` (e-mails séparés par des virgules) ; ces comptes voient l'onglet « Admin : demandes » sur Sellerex pour approuver ou refuser (un refus doit être motivé).
5. Pour Dprinting : implémenter `server/pod/dprinting.ts`, puis `update pod_providers set status='active' where slug='dprinting'`.

## Sécurité
- Clés des fournisseurs : chiffrées côté serveur, table `pod_connections` sans aucune règle RLS (illisible depuis le navigateur), seul « ••••1234 » est renvoyé au front.
- `user_id` et `status` viennent toujours du serveur (jeton, `pending`), jamais du corps de la requête.
- Aucun CORS : le front appelle sa propre origine.
- Sous-domaine : HSTS, `frame-ancestors 'none'`, `noindex`, `robots.txt` fermé. **CSP complète non faite** (à tester contre Supabase, OneSignal, polices).
- Sans effet sur la logique d'escrow existante.

## Questions ouvertes
Dprinting a-t-il une API ? Libération des fonds à J+7 : tous ou POD seulement ? Livraison POD : vendeur ou fournisseur ? Commission sur le coût de production inclus ? Jour de coupure du règlement hebdomadaire ?

## Pas encore fait
Création de produit POD dans le dashboard, envoi des commandes au fournisseur (après `verified_payments`), webhooks signés anti-rejeu, règlement hebdomadaire, prix de gros par paliers et espace d'achat pour les grossistes, écran admin de validation, OAuth/PKCE.

---

## Connexion avec Dprinting (décembre 2026)

Dprinting (impression à la demande, fabriqué en Haïti) est connecté à Vendza par un partenariat direct, sans compte séparé pour le vendeur.

### Qui peut vendre
Vendeur avec **identité vérifiée** (`profiles.statut_verification = 'verifie'`) et forfait **Pro local ou Pro national** non expiré. Vérifié à l'autorisation et de nouveau à l'échange du code.

### Les deux sens de connexion
- **Depuis Dprinting** : bouton « Vendre sur Vendza » → Sellerex (connexion Vendza) → retour sur Dprinting avec un code à usage unique (60 s, PKCE S256, adresse de retour exacte). Code : `server/sellerexOAuth.ts`.
- **Depuis Sellerex** : la carte Dprinting (page fournisseurs) a un bouton « Connecter avec Dprinting » (lien déduit de `DPRINTING_REDIRECT_URIS`) ; « ✓ Connecté » s'affiche ensuite (`sellerex_partner_links`).

### Du design à la commande
1. Le vendeur crée son design dans le studio Dprinting et fixe titre + prix. Prix minimum = coût Dprinting / (1 − commission maximale du forfait) : Pro local 15 %, Pro national 10 %. La commission Vendza est prélevée sur le **prix de vente total**.
2. Dprinting envoie un message **signé** (HMAC-SHA256 de « horodatage.corps », fenêtre de 5 min) à `POST /api/partner/dprinting/products` (`server/partnerDprinting.ts`). Vendza revérifie l'éligibilité et le prix plancher, copie les aperçus (liens temporaires de 5 min, empreinte SHA-256, https et même site que le partenaire uniquement) dans son bucket `images`, puis crée le produit (`pod_provider`, `pod_listing_id`, `pod_cost`). Rejouable sans doublon. Le fichier d'impression ne quitte jamais Dprinting.
3. Le client commande et paie sur Vendza (MonCash). Une fois le paiement **vérifié par le serveur** et la commande `payee`, `server/podDispatch.ts` (toutes les 60 s) envoie la commande à Dprinting (`POST /api/partner/orders` côté Dprinting) avec le client, la taille et le **code de livraison** du ticket. Une seule fois par commande (`pod_dispatches`).
4. Dprinting imprime et livre ; le client scanne le QR/code du ticket, ce qui libère le paiement comme pour toute commande Vendza.

### Décisions
Coût fixe Dprinting + commission Vendza ; publication libre + bouton « Signaler » (`product_reports`, table `product_reports`, lisible par l'administrateur dans Supabase) ; erreur d'impression : Dprinting réimprime à ses frais ; livraison par Dprinting avec le ticket Vendza ; le règlement entre Vendza et Dprinting reste à définir (les deux plateformes appartiennent au même propriétaire).

### Variables d'environnement
Vendza : `SELLEREX_ENABLED`, `SELLEREX_ENCRYPTION_KEY`, `DPRINTING_OAUTH_SECRET` (≥ 32 caractères, aussi utilisé pour signer les messages), `DPRINTING_REDIRECT_URIS`. Dprinting : `VENDZA_OAUTH_CLIENT_SECRET` (même valeur), `VENDZA_SELLEREX_URL`, `VENDZA_API_URL`.

### Migrations à appliquer
`20261205_sellerex_oauth.sql` (appliquée), `20261205_pod_products.sql`, `20261205_partner_links_reports.sql`.

### Pas encore fait
Retour du statut de fabrication/livraison de Dprinting vers Vendza ; réimpression par bouton ; vue administrateur des signalements ; versement à Dprinting ; test complet avec MonCash en production.
