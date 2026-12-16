# VOIDTAG — guide complet (tuto pas à pas)

> Dernière mise à jour : 16 décembre 2026
> Un seul fichier de mémoire : celui-ci. Tout ce qui est ci-dessous est déjà dans le dossier `voidnames/`.

---

## 1. En une page — ce qui existe et marche

| Brique | État |
|---|---|
| Site 8 vues (Accueil, Checker, Tarifs, Docs, FAQ, Discord, Confidentialité, Paiement) + vue **Propriétaire** | ✅ |
| Bilingue EN / FR (bouton dans le header) | ✅ |
| Checker 21 catégories, BYOP (proxies du client) | ✅ |
| Panier / Paiement : **Litecoin + PayPal**, l'acheteur choisit | ✅ |
| Vérification Litecoin temps réel (chaîne, sans faux paiement) | ✅ |
| PayPal : page PayPal ouverte, **montant exact pré-rempli**, retour IPN vérifié serveur | ✅ (à activer côté compte) |
| Panneau propriétaire (visites, comptes, commandes, clés, émettre/révoquer) | ✅ |
| Bot Discord (10 commandes : 5 publiques, 5 propriétaire) | ✅ |
| Base de données externe Turso | ✅ créée et branchée (`voidtag`, 16 tables poussées, réplique testée) |
| Domaine | ⏳ optionnel — URL Render gratuite en attendant (guide §8) |

**Se connecter en propriétaire** : clique « Se connecter avec Discord » avec ton compte `503994899096535050` (déjà dans `.env` → `DISCORD_OWNER_ID`). Une fois connecté, l'onglet **Owner** apparaît dans le menu (et dans le tiroir sur mobile) → `#/admin`.

---

## 2. Lancer le site sur ton PC (5 commandes)

Ouvrir PowerShell dans `F:\OJBS-OPENCODE3\voidnames` :

```powershell
npm.cmd install        # une seule fois
npm.cmd run migrate    # crée / met à jour la base (idempotent)
npm.cmd start          # démarre le site → http://localhost:8787
```

> Sur Windows, toujours `npm.cmd` (pas `npm` : PowerShell bloque `npm.ps1`).

Le serveur affiche au démarrage :

```
VOIDTAG api · http://localhost:8787 · port 8787
db …\data\voidtag.db · rails ltc+paypal
ltc ltc1qkxchgksvwr8w3h9n5s3lglakevzwlkfz8ygev3
```

Test rapide : ouvrir `http://localhost:8787/api/health` → `{"ok":true,…}`.

**Changer un prix** : uniquement dans `data/schema.sql` (bloc `INSERT INTO plans …`), puis `npm.cmd run migrate`.

---

## 3. Le panneau propriétaire (`#/admin`)

Accès : `http://localhost:8787/#/admin` (ou onglet **Owner**).

Il lit tout en direct dans la base :

- **Visites aujourd'hui / 7 jours** — une ligne par vue, sans cookie ni adresse (table `visits`, purgée après 30 jours).
- **Comptes** (nouveaux aujourd'hui) — **Clés actives** — **Recettes** (commandes payées).
- **Dernières commandes** (réf, formule, montant, rail, statut).
- **Derniers comptes** (pseudo, id, inscrit, dernière visite).
- **Dernières clés émises** (clé masquée, formule, id Discord, expiration).
- **Où vont les gens** (top vues sur 7 jours).
- **Émettre une clé** : id Discord + formule → la clé est liée au compte, visible dans son coffre.
- **Révoquer une clé** : colle la clé → révoquée partout, immédiatement.

Sécurité : le serveur refuse `/api/admin/*` à toute personne dont l'id Discord n'est pas dans `DISCORD_OWNER_ID` (+ `DISCORD_ADMIN_IDS`, séparés par des virgules). Cacher le lien n'est que de la politesse ; le contrôle est serveur.

> Pour te connecter en owner, il faut que le login Discord fonctionne (guide §8, étape 4 : URL de redirection). En local : `http://localhost:8787/auth/discord/callback`.

---

## 4. Le bot Discord — code, commandes, hébergement, invitation

Le bot est déjà écrit dans `bot/` :

```
bot/
  index.mjs        ← le code complet
  package.json
  .env.example     ← modèle
  .env             ← déjà rempli (token + secret recopiés depuis le .env du site)
  node_modules/    ← déjà installé
```

### 4.1 Ce qu'il fait — 10 commandes

**Publiques**

| Commande | Effet |
|---|---|
| `/site` | lien du site + invitation Discord |
| `/plan` | prix et limites en direct depuis la base |
| `/key` | ta clé et son état (réponse éphémère, visible de toi seul) |
| `/ping` | vérifie que l'API du site répond + latence |
| `/verify` | poste un message avec un bouton **Verify** (réservé aux admins du serveur) |

**Propriétaire uniquement (`OWNER_ID=503994899096535050`)**

| Commande | Effet |
|---|---|
| `/genkey user:<id> plan:<free\|day\|week\|month\|lifetime>` | émets une clé liée à un compte |
| `/orders [limit]` | factures Litecoin en attente (réf, montant, sats, compte, état) |
| `/confirm ref:<VT-…> [txid]` | règle une commande **vérifiée sur la chaîne** (sans txid : balaye l'adresse ; avec txid : contrôle adresse + montant) |
| `/revoke key:<VT-…> [reason]` | révoque une clé partout |
| `/stats` | clés, checks, hits, jobs, lanes, checks/s |

Aucune commande de ban / kick : le bot ne touche pas aux membres, sauf le rôle donné par `/verify` (bouton, un clic, aucun scan de masse ni DM).

### 4.2 Le connecter (déjà fait, à refaire seulement si tu changes le token)

Le bot ne parle jamais à la base directement. Il appelle l'API du site avec un secret partagé (`x-bot-secret`).

- `.env` du site (racine) contient : `BOT_API_SECRET=…` et `DISCORD_BOT_TOKEN=…`
- `bot/.env` contient les mêmes + `DISCORD_GUILD_ID`, `VERIFY_ROLE_ID`, `OWNER_ID`, `API_BASE=http://localhost:8787`

Lancer le bot (le site doit tourner en même temps) :

```powershell
npm.cmd run bot        # depuis voidnames/ → lit bot/.env
```

Attendu :

```
[bot] VOIDTAG#xxxx — 1 guild(s)
[bot] 10 commands registered on guild 1571961918783230003 (instant)
```

> `10 commands registered` = les 10 commandes du tableau ci-dessus, enregistrées immédiatement sur ton serveur.

Si le token est révoqué/régénéré dans le portail Discord : recopie-le dans **les deux** `.env` (racine : `DISCORD_BOT_TOKEN`, et `bot/.env`).

### 4.3 Comment obtenir le lien pour ajouter le bot à ton serveur

1. Va sur https://discord.com/developers/applications → ton application (Client ID `1581230243602108480`).
2. Menu **OAuth2** → **URL Generator**.
3. Coche les scopes : `bot` et `applications.commands`.
4. Permissions : `Manage Roles` (pour `/verify`), `Send Messages`, `Embed Links`, `View Channels`.
5. Copie l'URL générée en bas. C'est **ce lien** que tu ajoutes sur le site (bouton « Inviter le bot »).

Lien prêt à coller (mêmes réglages) :

```
https://discord.com/api/oauth2/authorize?client_id=1581230243602108480&permissions=268454912&scope=bot%20applications.commands
```

Ouvre-le, choisis ton serveur (`1571961918783230003`), autorise. Le bot arrive déjà avec ses commandes.

### 4.4 Héberger le bot gratuitement 24/7 (Render + pinger)

> Le bot ne tourne que si un processus tourne. Ton PC peut rester éteint grâce à cette étape.

1. Crée un compte GitHub (gratuit) et un dépôt **privé** (ex. `voidtag`).
2. Envoie le dossier `voidnames` dedans (sans `node_modules`, `.env`, `data/*.db` : déjà dans `.gitignore`).
   - Le plus simple sur mobile/PC : GitHub → *Add file* → *Upload files* (ou GitHub Desktop sur PC).
3. Va sur https://render.com → **New → Web Service** → connecte GitHub → choisis le dépôt.
4. Réglages :
   - **Root Directory** : `bot`
   - **Build Command** : `npm install`
   - **Start Command** : `npm start`
   - **Instance Type** : Free
5. Environment Variables (Render → Environment) :

```
DISCORD_BOT_TOKEN=…        (celui du portail Discord)
BOT_API_SECRET=…           (le même que sur le site)
API_BASE=https://TON-SITE.onrender.com   (ou ton domaine)
DISCORD_GUILD_ID=1571961918783230003
VERIFY_ROLE_ID=1581338052024991834
OWNER_ID=503994899096535050
```

   Le bot écoute sur `PORT` fourni par Render (serveur HTTP « voidtag bot ok » intégré au bot pour garder l'instance éveillée). En local, sans `PORT`, il n'ouvre aucun port.
6. Crée un compte gratuit sur https://cron-job.org → **New cronjob** → URL `https://TON-BOT.onrender.com/` toutes les **10 minutes**. Sans ce ping, Render endort le service au bout de ~15 min.
7. Déploie. Dans Render → **Logs**, tu dois lire `[bot] … — 1 guild(s)` et `10 commands registered`.

---

## 5. Paiements — comment ça marche vraiment

Deux rails, pilotés par une seule variable dans `.env` :

```
PAYMENTS=ltc,paypal      # ltc seul, paypal seul, ou les deux
```

- Les deux ouverts → l'acheteur choisit **Litecoin / PayPal** sur la page de paiement.
- Un seul nommé → l'autre rail disparaît de l'interface.
- Aucun → les boutons mènent au Discord.

### 5.1 Litecoin — vérification temps réel, zéro faux paiement

- Adresse : `ltc1qkxchgksvwr8w3h9n5s3lglakevzwlkfz8ygev3` (lecture seule, clé jamais sur le serveur).
- Chaque commande reçoit un **montant unique** (prix en sats + un nonce 0–19999 litoshis) : c'est lui l'identifiant.
- Le serveur interroge l'explorateur public `https://litecoinspace.org/api` (API Esplora, sans clé) toutes les 5 s côté navigateur (`/api/order/:ref/check`), et balaye les commandes en attente en arrière-plan.
- **Trois façons de faire constater le paiement** :
  1. Automatique : le balayage voit la transaction au bon montant → 1 confirmation → clé émise.
  2. Bouton **« J'ai payé »** : force un contrôle immédiat (accepté dès le mempool).
  3. Champ **« Identifiant de transaction »** : tu colles le txid, **Vérifier** → le serveur lit la chaîne et répond : `Payé — clé émise`, `Transaction vue — en attente d'une confirmation`, `montant différent`, `mauvaise adresse`, `déjà utilisée`, `introuvable`, `explorateur muet`, `txid invalide`.
- Un txid ne peut régler qu'une seule commande (index unique partiel en base). Un montant sans correspondance n'est jamais accepté : tolérance ±2000 sats, refus en cas d'égalité ambiguë entre deux commandes.
- **Vérifié contre la vraie chaîne** : txid réel → `wrong_address` ; txid inventé → `not_found` ; format faux → `bad_txid` ; facture lifetime → 68 372 093 sats au cours CoinGecko réel, `/check` en 193 ms.

### 5.2 PayPal — la page PayPal s'ouvre avec le montant exact

**Comme avant** : sur l'onglet PayPal, le montant exact est affiché, puis **« Continuer vers PayPal »** → le serveur redirige vers `paypal.com/cgi-bin/webscr` avec :

- `amount` = montant exact (ex. `4.99`), `currency_code=EUR`
- `item_name` = formule, `invoice` + `custom` = référence `VT-XXXXXXXX`
- `notify_url` = `https://TON-SITE/paypal/ipn`, `return` = `https://TON-SITE/paypal/return?ref=VT-XXXXXXXX`

Côté serveur, l'IPN est **entièrement revérifié** : postback `cmd=_notify-validate` vers PayPal, `receiver_email` = `PAYPAL_BUSINESS`, statut `Completed`, devise EUR, montant ≥ commande, référence existante. Remboursements / litiges → clé révoquée. Une fausse notification est rejetée (testé : répond `error`, n'émet rien).

**Pour que ça encaisse pour de vrai** (seule chose que je ne peux pas faire à ta place) :
1. `PAYPAL_BUSINESS` dans `.env` doit être l'e-mail du compte PayPal qui **reçoit** l'argent (actuellement `k2luhq@gmail.com`).
2. `PAYPAL_ENV=live` (déjà mis dans `.env`).
3. Sur Render, ajoute les mêmes variables dans *Environment*.
4. Reçois un premier paiement test (petit montant) → vérifie dans le tableau de bord PayPal que l'IPN arrive (il ne peut pas arriver sur `localhost`, seulement sur une URL publique : Render ou domaine).

Tant que `PAYPAL_ENV=sandbox` ou que l'adresse est vide : `PAYPAL_READY = false`, le bouton PayPal propose « Ouvrir un ticket sur Discord » au lieu d'une page morte.

---

## 6. Base de données externe (Turso) — 5 minutes, gratuit

**État : déjà fait.** La base `voidtag` (`libsql://voidtag-wozuhq.aws-eu-central-1.turso.io`) est branchée dans `.env`, les 16 tables sont poussées et la réplique a été testée (écriture locale → visible côté Turso). Garde les étapes ci-dessous pour la config Render : il faut y recopier `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN`.

Ton PC s'éteint → la base doit vivre ailleurs. Le serveur utilise `libsql` : un fichier local **répliqué** vers Turso.

1. Va sur https://turso.tech → **Sign in** (GitHub ou e-mail) → plan gratuit.
2. **Create Database** : nom `voidtag`, région la plus proche (ex. `eu-central` / Francfort).
3. Sur la page de la base, copie l'URL : `libsql://voidtag-<ton-compte>.<région>.turso.io`
4. Clique **Create Token** (droits lecture/écriture) → copie le token (il ne s'affiche qu'une fois).
5. Dans `.env` (racine) :

```
TURSO_DATABASE_URL=libsql://voidtag-….turso.io
TURSO_AUTH_TOKEN=eyJ…
```

6. Applique le schéma et pousse-le :

```powershell
npm.cmd run migrate
```

   Attendu : la liste des 16 tables + `replica pushed upstream`.
7. Redémarre : `npm.cmd start`. La réplica se synchronise au boot et après chaque écriture critique (clé, commande, session).
8. Vérifie dans le tableau de bord Turso (onglet **Studio / Data**) que les tables existent.

> Sans ces deux variables, le site tourne sur le fichier local `data/voidtag.db` (parfait pour tester).
> Sur Render : ajoute `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN` dans *Environment*.

---

## 7. Héberger le site gratuitement (Render + pinger)

1. Même dépôt GitHub privé que le bot (dossier `voidnames`).
2. Render → **New → Web Service** → même dépôt.
   - **Root Directory** : laissez vide (ou `voidnames` si le dépôt contient le dossier)
   - **Build Command** : `npm install`
   - **Start Command** : `npm start`
   - **Instance Type** : Free
3. **Environment** — recopie les variables de ton `.env` en remplaçant :

```
PUBLIC_ORIGIN=https://TON-SITE.onrender.com
DISCORD_REDIRECT_URI=https://TON-SITE.onrender.com/auth/discord/callback
PAYMENTS=ltc,paypal
LTC_ADDRESS=ltc1qkxchgksvwr8w3h9n5s3lglakevzwlkfz8ygev3
PAYPAL_BUSINESS=k2luhq@gmail.com
PAYPAL_ENV=live
TURSO_DATABASE_URL=…
TURSO_AUTH_TOKEN=…
SESSION_SECRET=…        (garde celui du .env)
DISCORD_OWNER_ID=503994899096535050
DISCORD_CLIENT_ID=1581230243602108480
DISCORD_CLIENT_SECRET=…
BOT_API_SECRET=…
DISCORD_BOT_TOKEN=…
DISCORD_GUILD_ID=1571961918783230003
DISCORD_VIP_ROLE_ID=1581338052024991834
```

   (Tout le reste de `.env` peut être recopié tel quel.)
4. Portail Discord → ton application → **OAuth2 → Redirects** → ajoute `https://TON-SITE.onrender.com/auth/discord/callback` (et plus tard `https://tondomaine/auth/discord/callback`).
5. Cron-job.org → nouveau job toutes les 10 min sur `https://TON-SITE.onrender.com/api/health`.
6. Ouvre le site, connecte-toi avec Discord, va sur `#/admin` → tu es propriétaire.

---

## 8. Domaine (quand tu l'auras choisi)

1. Achète-le (Cloudflare Registrar ou OVH, ~10 €/an — c'est le seul vrai coût).
2. Render → ton service → **Settings → Custom Domain** → ajoute `voidtag.xxx` → Render donne un CNAME → ajoute-le chez le registrar.
3. Remplace partout :
   - Render : `PUBLIC_ORIGIN=https://voidtag.xxx`, `DISCORD_REDIRECT_URI=https://voidtag.xxx/auth/discord/callback`
   - Portail Discord → Redirects : ajoute l'URL en `https`
   - `bot/.env` (et env Render du bot) : `API_BASE=https://voidtag.xxx`
4. C'est tout : le site, le bot, PayPal IPN et le retour OAuth suivent automatiquement.

---

## 9. Sécurité en place (rien à faire)

- En-têtes CSP stricts (le site refuse d'être encadré dans une iframe), `X-Content-Type-Options`, `Referrer-Policy`, HSTS en prod.
- Limiteur de débit : auth, création de commande, vérification (`/check` 60/min), visites (120/min), bot (secret partagé).
- Sessions : cookie `HttpOnly`, `SameSite=Lax`, `Secure` en prod, hash SHA-256 en base, expiration.
- Clés : `VT-XXXX-XXXX-XXXX` générées avec `crypto.randomBytes`, jamais devinables ; liaison compte permanente ; coffre.
- Gratuit : 1 clé gratuite par `discord_id` à vie + 3/IP/jour + preuve de travail (`FREE_POW_BITS=16`) ou Turnstile si configuré. Âge minimum 16 ans.
- Admin : ids Discord uniquement (`DISCORD_OWNER_ID` + `DISCORD_ADMIN_IDS`), aucun paramètre d'URL ne promeut.
- Visites : comptées sans cookie ni IP (une ligne `day + path`), purgées après 30 jours.

---

## 10. Fichiers utiles

```
voidnames/
  .env                  configuration locale (jamais commit)
  .env.example          modèle documenté
  NOTES.md              CE fichier — seule mémoire du projet
  package.json          npm start / dev / migrate / bot
  server/
    index.mjs           API + site + paiements + admin + routes bot
    db.mjs              libsql (fichier local ou réplique Turso)
    pay/ltc.mjs         cours, sats, lecture chaîne, verify()
    security.mjs        rate-limit, CSP, safeFetch, IP client
  data/schema.sql       tables + prix (source unique des prix)
  scripts/migrate.mjs   applique le schéma
  web/
    index.html          toutes les vues (+ #view-admin)
    app.js              logique front (checkout, LTC, PayPal, admin)
    i18n.js             dictionnaire EN → FR (par texte source)
    styles.css          design
  bot/
    index.mjs           bot Discord complet (9 commandes)
    .env.example        modèle
```

---

## 11. Pièges connus (à lire avant de bricoler)

- **Windows** : `npm.cmd`, jamais `npm`.
- **Ne pas éditer les fichiers source avec PowerShell** (`Get-Content`/`Set-Content` détruisent l'UTF-8). Utiliser un éditeur ou Node.
- **Prix** : uniquement dans `data/schema.sql` puis `npm.cmd run migrate`.
- **Suppression de compte** : `orders.license_id` et `licenses.order_id` se référencent mutuellement → mettre `orders.license_id = NULL` avant de supprimer l'un ou l'autre.
- **PayPal sans URL publique** : l'IPN ne peut pas arriver sur `localhost`. Le paiement réel n'est vérifié qu'en ligne.
- **Render free s'endort** sans pinger (cron-job.org toutes les 10 min). Idem pour le bot.
- **Bot** : `npm.cmd run bot` lit `bot/.env` ; le lancer depuis `bot/` avec `npm.cmd start` fait pareil.
- **Migrate sur Turso** : toujours lancer `npm.cmd run migrate` avec les variables Turso pour pousser le schéma.

---

## 12. Journal — 15/16 décembre 2026

- Double rail de paiement (Litecoin + PayPal) sur la page de paiement, prix en direct depuis la base.
- Vérification Litecoin temps réel : `ltc.verify()`, `/api/order/:ref/check` (accepte `{txid}`), `verifyAndSettle()`, montant unique, anti-rejeu txid, UI « Identifiant de transaction » + « Vérifier ».
- PayPal : page ouverte avec le montant exact pré-rempli, `invoice/custom` = référence, IPN revérifié (postback, destinataire, devise, montant, remboursement → révocation), `/paypal/return` (route corrigée : `/pay/return` était capturée par `/pay/:plan`), `/paypal/ipn` testé faux → rejeté.
- Panneau propriétaire `/api/admin/*` + vue `#/admin` (KPI, tableaux, émettre/révoquer), lien Owner conditionnel, `POST /api/visit` sans cookie, table `visits`.
- Bot Discord complet dans `bot/` (5 commandes publiques + 5 owner), testé contre l'API réelle (13 endpoints, 200/400/401/404 corrects), écoute `PORT` pour Render.
- Logo PayPal officiel : monogramme double-P dans le rail et la pastille, wordmark deux tons (`#003087` / `#009CE0`), corrigé dans le fil de confiance et les cartes.
- Design fluide : header qui s'efface au défilement descendant (revient au geste inverse), pression des cartes sur mobile, montants tabulaires, transition au changement de rail, cartes de tarif qui se soulèvent, panneau admin.
- Base : purge des données de test → 0 utilisateur, 0 commande, 0 clé, 0 session, 0 visite ; `PRAGMA integrity_check` = ok.

## 13. Ce qui reste (toi seulement)

1. Créer la base Turso et coller URL + token (§6).
2. Choisir le domaine, acheter, brancher (§8).
3. Créer le dépôt GitHub privé et déployer sur Render (site + bot) (§4.4, §7).
4. Vérifier `PAYPAL_BUSINESS` = compte qui reçoit, faire un petit paiement test une fois en ligne.
5. Envoyer une vraie transaction Litecoin quand tu veux valider le circuit complet en conditions réelles.
6. M'envoyer le lien d'invitation du bot pour l'ajouter sur le site (bouton Discord).
