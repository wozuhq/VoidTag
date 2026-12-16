/* VOIDTAG — EN/FR layer.
   One dictionary keyed by the English source string. The DOM pass walks text
   nodes, so nothing in index.html needs marking up: a node whose normalised
   content matches a key is swapped, and its English original is kept in a
   WeakMap for the way back. JS-rendered copy (plans, FAQ, hits) is covered the
   same way as long as apply() runs after the render — the walker sees fresh
   English nodes and translates them.
   The choice lives in localStorage and is applied before first paint. */
(function () {
  'use strict';

  var STORE = 'vt_lang';
  var SKIP = { SCRIPT: 1, STYLE: 1, PRE: 1, CODE: 1, SVG: 1, CANVAS: 1, TEXTAREA: 1, INPUT: 1 };

  /* Whitespace inside a source sentence is normalised, so the keys below are
     written as single-line strings even when the markup wraps them. */
  var FR = {
    /* ------------------------------------------------------------- chrome */
    'Home': 'Accueil',
    'Pricing': 'Tarifs',
    'Sign in': 'Connexion',
    'Sign out': 'Déconnexion',
    'snow': 'neige',
    'Account': 'Compte',
    'Checker': 'Checker',

    /* --------------------------------------------------------------- hero */
    'Discord handle intelligence · engine v2': 'Intelligence de pseudos Discord · moteur v2',
    'Claim the name': 'Prenez le nom',
    'before someone': 'avant que',
    'else does.': 'quelqu\'un d\'autre ne le fasse.',
    'VoidTag walks Discord\'s username space at whatever width your proxy pool can carry, and hands back the handles nobody holds yet. You bring the proxies. We bring the engine, the lanes and the ledger.':
      'VoidTag parcourt l\'espace des pseudos Discord à la largeur que votre pool de proxies peut porter, et rend les handles que personne ne détient encore. Vous apportez les proxies. Nous apportons le moteur, les lanes et le registre.',
    'Open VoidTag': 'Ouvrir VoidTag',
    'See plans': 'Voir les offres',
    '3–6 characters': '3–6 caractères',
    '21 categories, exact counts': '21 catégories, comptes exacts',
    'hard response cap': 'plafond de réponse',
    'your proxies, your lanes': 'vos proxies, vos lanes',
    'illustration': 'illustration',
    'Rendered illustration. Nothing above is a request or a real verdict.':
      'Illustration rendue. Rien ci-dessus n\'est une requête ni un vrai verdict.',

    /* ------------------------------------------------------------- console */
    'The console': 'La console',
    'What a run looks like': 'À quoi ressemble un run',
    'Stream on the left, verdicts as they land. The panel below is a rendering demo built from a fixed word list — it does not contact Discord.':
      'Le flux à gauche, les verdicts à mesure qu\'ils tombent. Le panneau ci-dessous est une démo visuelle construite sur une liste de mots fixe — elle ne contacte pas Discord.',
    'SIMULATED': 'SIMULÉ',
    'checked': 'vérifiés',
    'open': 'ouverts',
    'simulated throughput · last 60 s': 'débit simulé · 60 dernières s',
    'This feed is fake.': 'Ce flux est faux.',
    'Every handle, verdict and number in this panel is generated in your browser from a short word list. No request leaves the page, no proxy is contacted, and no result here is real. It exists to show the shape of the console, nothing else.':
      'Chaque pseudo, verdict et chiffre de ce panneau est généré dans votre navigateur à partir d\'une courte liste de mots. Aucune requête ne quitte la page, aucun proxy n\'est contacté, et aucun résultat ici n\'est réel. Il n\'existe que pour montrer la forme de la console.',

    /* --------------------------------------------------------------- bento */
    'Under the lid': 'Sous le capot',
    'Six things the engine refuses to get wrong': 'Six choses que le moteur refuse de rater',
    'Every one of these costs throughput. All of them are wired in anyway.':
      'Chacune coûte du débit. Toutes sont câblées quand même.',
    'The verdict rule': 'La règle du verdict',
    'A handle is OPEN when the body says it is.': 'Un handle est OPEN quand le corps le dit.',
    'Not when the status code looks right. Not when a proxy returns nothing. The response body is parsed as JSON first, once, strictly — then read for':
      'Pas quand le code de statut a l\'air bon. Pas quand un proxy ne renvoie rien. Le corps de la réponse est parsé en JSON d\'abord, une fois, strictement — puis lu pour',
    '. A regex on raw HTML is how checkers invent usernames that were never free.':
      '. Une regex sur du HTML brut, c\'est comme ça que les checkers inventent des pseudos jamais libres.',
    'conservative by design': 'conservateur par choix',
    'Memory': 'Mémoire',
    '64 KB, then the pipe is cut.': '64 Ko, puis on coupe le tuyau.',
    'A response bigger than the cap is drained and dropped. A hostile or broken proxy cannot stream the process out of memory.':
      'Une réponse plus grosse que le plafond est vidée et jetée. Un proxy hostile ou cassé ne peut pas noyer le process.',
    'Rate limits': 'Rate limits',
    'Waits as long as it must.': 'Attend aussi longtemps qu\'il faut.',
    'is read off the body and honoured up to 900 seconds before a lane is parked.':
      'est lu dans le corps et respecté jusqu\'à 900 secondes avant qu\'une lane soit garée.',
    'Bad exit never becomes a hit.': 'Une sortie cassée ne devient jamais un hit.',
    'Timeout, TLS failure, closed tunnel, empty body — each is its own status and never a verdict. A dead proxy gets quarantined, not retried forever.':
      'Timeout, échec TLS, tunnel fermé, corps vide — chacun a son statut et jamais un verdict. Un proxy mort est mis en quarantaine, pas réessayé sans fin.',
    'PROXY_ERR ≠ OPEN': 'PROXY_ERR ≠ OPEN',
    'Transport': 'Transport',
    'Bring your own pool.': 'Apportez votre pool.',
    'Paste a list or point at an API. Credentials stay in your browser and go straight to the engine — we never resell, host or rotate a shared pool.':
      'Collez une liste ou pointez une API. Les identifiants restent dans votre navigateur et vont droit au moteur — nous ne revendons, n\'hébergeons et ne faisons jamais tourner de pool partagé.',
    'BYOP · always': 'BYOP · toujours',
    'Ownership': 'Propriété',
    'One key. One Discord account. Nothing to lose.': 'Une clé. Un compte Discord. Rien à perdre.',
    'A key binds to the first account that activates it and stays in your vault — full string, plan, lanes, expiry, daily counter. Reinstall the browser, change the machine, come back in a year: it is still there.':
      'Une clé se lie au premier compte qui l\'active et reste dans votre coffre — chaîne complète, offre, lanes, expiration, compteur du jour. Réinstallez le navigateur, changez de machine, revenez dans un an : elle est toujours là.',
    'VOID-••••-••••-••••': 'VT-••••-••••-••••',
    'vault': 'coffre',
    'permanent binding': 'liaison permanente',

    /* --------------------------------------------------------------- track */
    'The run': 'Le run',
    'Four movements, start to hit': 'Quatre mouvements, du départ au hit',
    'Key in, gate opens': 'Clé entrée, porte ouverte',
    'Sign in with Discord, drop your key once. The gate reads the plan and unlocks the lanes your tier carries.':
      'Connectez-vous avec Discord, entrez votre clé une fois. La porte lit l\'offre et ouvre les lanes que votre palier porte.',
    'Category and pool': 'Catégorie et pool',
    'Pick a shape —': 'Choisissez une forme —',
    ', set lanes, paste your proxies. The engine tests before it spends.':
      ', réglez les lanes, collez vos proxies. Le moteur teste avant de dépenser.',
    'Lanes run': 'Les lanes tournent',
    'Random or sequential, with the cursor persisted so a stop and resume never re-walks the same ground.':
      'Aléatoire ou séquentiel, avec le curseur persisté : un arrêt puis une reprise ne refait jamais le même terrain.',
    'Hits land': 'Les hits tombent',
    'OPEN only. Deduplicated, timestamped, exportable. Claim it on Discord before the counter rolls.':
      'OPEN uniquement. Dédupliqués, horodatés, exportables. Réclamez-le sur Discord avant que le compteur tourne.',

    /* ---------------------------------------------------------------- byop */
    'BYOP — bring your own pool': 'BYOP — votre propre pool',
    'The proxies are yours. That is the whole point.': 'Les proxies sont à vous. C\'est tout l\'intérêt.',
    'VOIDTAG never sells, shares or silently rotates a pool behind you. Every lane runs over your addresses, so throughput is exactly what you feed it and nobody else\'s traffic touches your IPs. A key opens the engine — the pool is what makes it move. Without one, there is nothing to scan.':
      'VOIDTAG ne vend, ne partage et ne fait jamais tourner un pool dans votre dos. Chaque lane passe par vos adresses : le débit est exactement ce que vous fournissez et le trafic de personne d\'autre ne touche vos IP. Une clé ouvre le moteur — le pool, c\'est ce qui le fait avancer. Sans pool, il n\'y a rien à scanner.',
    'Get a pool on our Discord': 'Prendre un pool sur notre Discord',
    'Tested before we list them. Cheapest tiers are fine — 50 good addresses beat 5 000 dead ones.':
      'Testés avant d\'être listés. Les paliers les moins chers suffisent — 50 bonnes adresses valent mieux que 5 000 mortes.',
    'Paste a list': 'Collez une liste',
    'one per line, or one full URL per line.': 'une par ligne, ou une URL complète par ligne.',
    'Point at an API': 'Pointez une API',
    'Any endpoint that returns a list. The pool is tested before a run starts.':
      'N\'importe quel endpoint qui renvoie une liste. Le pool est testé avant chaque run.',
    'Or take the partner pool': 'Ou prenez le pool partenaire',
    'FlameProxies — the reseller we run ourselves, linked inside the server.':
      'FlameProxies — le revendeur que nous tenons nous-mêmes, lié dans le serveur.',

    /* ----------------------------------------------------------------- cta */
    'Start free. Scale when the pool does.': 'Commencez gratuitement. Montez quand le pool suit.',
    'Free tier carries 16 lanes and needs no card. Paid tiers go to 512.':
      'Le palier gratuit porte 16 lanes, sans carte. Les paliers payants vont jusqu\'à 512.',
    'The free tier carries 16 lanes and 500 checks, every category open. Paid tiers go to 512 lanes.':
      'Le palier gratuit porte 16 lanes et 500 vérifications, toutes les catégories ouvertes. Les paliers payants vont jusqu\'à 512 lanes.',
    'From 1,99 € — 24 h entry tier': 'Dès 1,99 € — palier 24 h',
    'Compare plans': 'Comparer les offres',
    'Join Discord': 'Rejoindre le Discord',

    /* ------------------------------------------------------------- checker */
    'Engine': 'Moteur',
    'Runs on the server against your proxies. The browser only drives it.':
      'Tourne sur le serveur avec vos proxies. Le navigateur ne fait que piloter.',
    'offline': 'hors ligne',
    'VoidTag is locked': 'VoidTag est verrouillé',
    'Sign in with Discord and load a key to open the engine. Keys are issued by the server the moment a payment verifies.':
      'Connectez-vous avec Discord et chargez une clé pour ouvrir le moteur. Les clés sont émises par le serveur dès qu\'un paiement est vérifié.',
    'Sign in with Discord': 'Se connecter avec Discord',
    'or': 'ou',
    'Load key': 'Charger la clé',
    'Keys are bound to the first Discord account that activates them. Yours stays in the vault, permanently.':
      'Les clés sont liées au premier compte Discord qui les active. La vôtre reste dans le coffre, définitivement.',
    'No active key on this account': 'Aucune clé active sur ce compte',
    'Your account is linked but no key is active on it. Buy a tier, or paste a key you were given — the gate opens as soon as it binds.':
      'Votre compte est lié mais aucune clé n\'y est active. Achetez un palier, ou collez une clé qu\'on vous a donnée — la porte s\'ouvre dès qu\'elle se lie.',
    'This key was revoked. Open a ticket in Discord if that is unexpected.':
      'Cette clé a été révoquée. Ouvrez un ticket sur Discord si c\'est inattendu.',
    'revoked': 'révoquée',
    'never': 'jamais',
    'What you get': 'Ce que vous obtenez',
    'Plan-aware lanes': 'Lanes selon l\'offre',
    'Free 16 → Lifetime 512, enforced server side.': 'Gratuit 16 → À vie 512, imposé côté serveur.',
    'Persisted cursor': 'Curseur persisté',
    'Stop a sequential run, resume without re-walking.': 'Arrêtez un run séquentiel, reprenez sans refaire le chemin.',
    'Your own proxies': 'Vos propres proxies',
    'Paste a list or an API. Never shared.': 'Une liste ou une API. Jamais partagés.',
    'Export on paid tiers': 'Export sur les paliers payants',
    'Hits as CSV, deduplicated and timestamped.': 'Les hits en CSV, dédupliqués et horodatés.',
    'Categories': 'Catégories',
    'Pick one or several. Lowercase only — uppercase is not a thing on Discord.':
      'Choisissez-en une ou plusieurs. Minuscules uniquement — les majuscules n\'existent pas sur Discord.',
    'Clear': 'Vider',
    'All': 'Tout',
    'Numeric': 'Numérique',
    'Letters': 'Lettres',
    'Alnum': 'Alphanum',
    'Semi': 'Semi',
    'Words': 'Mots',
    'Searchable space': 'Espace à chercher',
    'Semi formats carry one separator,': 'Les formats semi portent un séparateur,',
    ', so': ', donc',
    'is 4 characters long. Words and repeat run against a dictionary, not against a fixed alphabet size.':
      'fait 4 caractères de long. Les mots et les repeat passent par un dictionnaire, pas par une taille d\'alphabet fixe.',
    'Controls': 'Réglages',
    'Selection': 'Sélection',
    'No category selected. Pick above.': 'Aucune catégorie. Choisissez au-dessus.',
    'Order': 'Ordre',
    'Random': 'Aléatoire',
    'Sequential': 'Séquentiel',
    'Lanes': 'Lanes',
    'Proxy pool': 'Pool de proxies',
    'Test pool': 'Tester le pool',
    'Start': 'Démarrer',
    'Pause': 'Pause',
    'Stop': 'Arrêter',
    'The engine endpoint answers': 'L\'endpoint du moteur répond',
    'until it is deployed. The interface is already wired to it.':
      'tant qu\'il n\'est pas déployé. L\'interface est déjà câblée dessus.',
    'Stream': 'Flux',
    'Hits': 'Hits',
    'Pool': 'Pool',
    'idle': 'au repos',
    'handle': 'pseudo',
    'preset': 'catégorie',
    'found': 'trouvé',
    'No hits yet. Start a run.': 'Aucun hit. Démarrez un run.',
    'Pool is empty. Paste proxies on the left.': 'Pool vide. Collez des proxies à gauche.',
    'Drop a proxy list': 'Déposez une liste de proxies',
    'Size': 'Taille',
    'Alphanumeric': 'Alphanumérique',
    'Semi — one separator': 'Semi — un séparateur',
    'Words & repeat': 'Mots & répétition',
    'stopped': 'arrêté',

    /* ------------------------------------------------------------- pricing */
    'Access': 'Accès',
    'Pick a lane.': 'Choisissez une lane.',
    'One key, one Discord account, no subscription traps. The daily counter resets at 00:00 UTC and the lane cap is enforced by the engine.':
      'Une clé, un compte Discord, aucun piège d\'abonnement. Le compteur du jour se remet à zéro à 00:00 UTC et le plafond de lanes est imposé par le moteur.',
    'Try it first': 'Essayez d\'abord',
    'No card, no key, 16 lanes, 500 checks a day. Enough to see whether your pool is worth a paid tier.':
      'Sans carte, sans clé, 16 lanes, 500 vérifications par jour. De quoi voir si votre pool vaut un palier payant.',
    'Claim free': 'Prendre le gratuit',
    'Claim free on Discord': 'Prendre le gratuit sur Discord',
    'forever, to test your pool': 'pour toujours, pour tester votre pool',
    'Key issued on Discord': 'Cl\xE9 d\xE9livr\xE9e sur Discord',
    'Checkout runs on PayPal': 'Le paiement passe par PayPal',
    'Card or balance. Nothing is stored here.': 'Carte ou solde. Rien n\'est stocké ici.',
    'Order reference attached to the payment': 'Référence de commande attachée au paiement',
    'Amount checked against the plan before a key exists': 'Montant vérifié contre l\'offre avant qu\'une clé existe',
    'Key lands in your vault the moment it verifies': 'La clé arrive dans votre coffre dès la vérification',
    'Side by side': 'Côte à côte',
    'What changes between tiers': 'Ce qui change entre les paliers',
    'Capability': 'Capacité',
    'Free': 'Gratuit',
    '7 days': '7 jours',
    'Monthly': 'Mensuel',
    'Lifetime': 'À vie',
    'Checks per day': 'Vérifications par jour',
    'All 21 categories': 'Les 21 catégories',
    'Sequential cursor kept': 'Curseur séquentiel conservé',
    'Sequential cursor': 'Curseur séquentiel',
    'Bring your own proxy pool': 'Votre propre pool de proxies',
    'CSV export': 'Export CSV',
    'Priority queue': 'File prioritaire',
    'Private lane pool': 'Pool de lanes privé',
    'yes': 'oui',
    'no': 'non',

    /* --------------------------------------------------------------- plans */
    '24 hours': '24 heures',
    'one day of full access': 'une journée d\'accès complet',
    'BEST VALUE': 'MEILLEUR RAPPORT',
    'seven days, no renew': 'sept jours, sans renouvellement',
    'MOST PICKED': 'LE PLUS CHOISI',
    '30 days, one payment': '30 jours, un paiement',
    'one payment, no expiry': 'un paiement, sans expiration',
    '128 lanes': '128 lanes',
    '25 000 checks that day': '25 000 vérifications ce jour-là',
    'Sequential cursor carried over': 'Curseur séquentiel conservé',
    '256 lanes': '256 lanes',
    '60 000 checks per day': '60 000 vérifications par jour',
    'Pool health checks': 'Tests de santé du pool',
    '512 lanes': '512 lanes',
    '150 000 checks per day': '150 000 vérifications par jour',
    '512 lanes, forever': '512 lanes, à vie',
    'Every future category': 'Toutes les futures catégories',
    'One payment. No renewal, no expiry, every category added later.':
      'Un paiement. Sans renouvellement, sans expiration, toutes les futures catégories incluses.',
    'per day over a year': 'par jour sur un an',

    /* ---------------------------------------------------- category cards */
    'Very searched': 'Très recherché',
    'Rare': 'Rare',
    'Nearly saturated': 'Presque saturé',
    'Very sought after': 'Très demandé',
    'Aesthetic and readable': 'Esthétique et lisible',
    'Very readable': 'Très lisible',
    'High demand': 'Forte demande',
    'Good short compromise': 'Bon compromis court',
    'Wide choice': 'Large choix',
    'Huge volume': 'Volume énorme',
    'combinations': 'combinaisons',
    '3 chars': '3 car.',
    '4 chars': '4 car.',
    '5 chars': '5 car.',
    '6 chars': '6 car.',
    'variable': 'variable',
    'Preset': 'Catégorie',
    'Category': 'Catégorie',
    'category': 'catégorie',
    'The name is the shape.': 'Le nom est la forme.',
    'is three digits,': 'est trois chiffres,',
    'is four letters,': 'est quatre lettres,',
    'is four lowercase alphanumerics. A semi format carries one separator,':
      'est quatre caractères alphanumériques minuscules. Un format semi porte un séparateur,',
    ', anywhere inside it, so': ', n\'importe où à l\'intérieur, donc',
    'is four characters long. Words and repeat run against a dictionary and have no fixed size.':
      'fait quatre caractères. Les mots et repeat tournent sur un dictionnaire et n\'ont pas de taille fixe.',
    'Presets': 'Catégories',
    'Repeated runs — aaa, 7777, vvoo': 'Runs répétés — aaa, 7777, vvoo',
    'English dictionary, no dots or accents': 'Dictionnaire anglais, sans points ni accents',
    'French dictionary, no dots or accents': 'Dictionnaire français, sans points ni accents',

    /* ---------------------------------------------------------------- docs */
    'Reference': 'Référence',
    'The contract the browser talks to. Useful if you want to drive the engine from your own script instead of this page.':
      'Le contrat auquel le navigateur parle. Utile si vous voulez piloter le moteur depuis votre propre script plutôt que cette page.',
    'Verdicts': 'Verdicts',
    'Catégories': 'Catégories',
    'Keys': 'Clés',
    'The endpoint': 'L\'endpoint',
    'VoidTag targets one route. No token, no cookie, no login — it is the route Discord\'s own client uses while you type a handle into the profile editor.':
      'VoidTag vise une seule route. Pas de token, pas de cookie, pas de login — c\'est la route que le client Discord lui-même utilise quand vous tapez un pseudo dans l\'éditeur de profil.',
    'Every request carries': 'Chaque requête porte',
    ',': ',',
    'and a matching': 'et un',
    '. A plain HTTP client with none of those reads as a script and gets filtered before the username is even looked up.':
      '. Un client HTTP nu, sans rien de tout ça, se lit comme un script et se fait filtrer avant même que le pseudo soit regardé.',
    'Meaning': 'Signification',
    'Row saved?': 'Ligne gardée ?',
    'Body parsed,': 'Corps parsé,',
    'Rejected shape — length, alphabet, reserved.': 'Forme refusée — longueur, alphabet, réservé.',
    'present. Lane parks.': 'présent. La lane se gare.',
    'Timeout, TLS, tunnel, empty body.': 'Timeout, TLS, tunnel, corps vide.',
    'Edge challenge. Proxy is quarantined.': 'Challenge de l\'edge. Le proxy est mis en quarantaine.',
    'counter only': 'compteur seul',
    'If a response cannot be read as JSON it is never OPEN. The engine would rather miss a free handle than hand you a taken one.':
      'Si une réponse ne se lit pas en JSON, elle n\'est jamais OPEN. Le moteur préfère rater un handle libre que vous en donner un déjà pris.',
    'Presets': 'Catégories',
    'Shape': 'Forme',
    'Space': 'Espace',
    'Example': 'Exemple',
    '3 lowercase': '3 minuscules',
    '3 lowercase + digits': '3 minuscules + chiffres',
    '4 lowercase': '4 minuscules',
    '4 mixed': '4 mixtes',
    '5 lowercase': '5 minuscules',
    '5 mixed': '5 mixtes',
    '6 lowercase': '6 minuscules',
    '4 digits': '4 chiffres',
    '5 digits': '5 chiffres',
    'consonant · vowel · digit': 'consonne · voyelle · chiffre',
    'consonant · vowel · consonant': 'consonne · voyelle · consonne',
    'same character, n×': 'même caractère, n×',
    'dictionary word': 'mot du dictionnaire',
    'variable': 'variable',
    '3 digits': '3 chiffres',
    '6 digits': '6 chiffres',
    '4 lowercase + digits': '4 minuscules + chiffres',
    '5 lowercase + digits': '5 minuscules + chiffres',
    '6 lowercase + digits': '6 minuscules + chiffres',
    '3 digits + separator': '3 chiffres + séparateur',
    '4 digits + separator': '4 chiffres + séparateur',
    '3 lowercase + separator': '3 minuscules + séparateur',
    '4 lowercase + separator': '4 minuscules + séparateur',
    '3 lowercase + digits + separator': '3 minuscules + chiffres + séparateur',
    '4 lowercase + digits + separator': '4 minuscules + chiffres + séparateur',
    'Numeric · 10 digits': 'Numérique · 10 chiffres',
    'Letters · a–z': 'Lettres · a–z',
    'Alphanumeric · a–z0–9': 'Alphanumérique · a–z0–9',
    'Semi · one separator,': 'Semi · un séparateur,',
    'or': 'ou',
    ', 4 positions': ', 4 positions',
    'Patterns & dictionary': 'Motifs & dictionnaire',
    'Sequential mode writes its cursor after every batch. Pause, restart the process, resume next week — the walk continues where it stopped.':
      'Le mode séquentiel écrit son curseur après chaque lot. Pause, redémarrage du process, reprise la semaine suivante — la marche continue où elle s\'est arrêtée.',
    'Proxies — BYOP': 'Proxies — BYOP',
    'One entry per line. Four formats are read, and anything unreadable is skipped with a line number so you can fix the paste instead of guessing.':
      'Une entrée par ligne. Quatre formats sont lus, et tout ce qui est illisible est ignoré avec un numéro de ligne pour que vous corrigiez le collage au lieu de deviner.',
    'opens a socket per entry, then asks the target for a healthy response. Dead entries are quarantined and never used for a verdict.':
      'ouvre un socket par entrée, puis demande une réponse saine à la cible. Les entrées mortes sont mises en quarantaine et jamais utilisées pour un verdict.',
    'A key binds to the first Discord account that activates it. Binding is permanent.':
      'Une clé se lie au premier compte Discord qui l\'active. La liaison est permanente.',
    'Every key you own is listed in the vault with plan, lanes, expiry and today\'s counter.':
      'Chaque clé que vous possédez est listée dans le coffre avec l\'offre, les lanes, l\'expiration et le compteur du jour.',
    'Expiry is evaluated server side on every call — a stale client cannot extend a plan.':
      'L\'expiration est évaluée côté serveur à chaque appel — un client périmé ne peut pas prolonger une offre.',
    'Keys are issued automatically after a verified payment. Never before.':
      'Les clés sont émises automatiquement après un paiement vérifié. Jamais avant.',

    /* ----------------------------------------------------------------- faq */
    'Answers': 'Réponses',
    'Questions that come up every week.': 'Les questions qui reviennent chaque semaine.',
    'If yours is not here, the Discord has a support channel and a human who reads it.':
      'Si la vôtre n\'y est pas, le Discord a un salon support et un humain qui le lit.',
    'Ask in Discord': 'Demander sur Discord',
    'Is the console on the home page a real run?': 'La console de la page d\'accueil est-elle un vrai run ?',
    'No. It is a rendering demo. Every handle, verdict and counter in that panel is generated in your browser from a fixed word list — no request is sent, no proxy is touched, and none of those results are real. The live console only exists inside VoidTag once a key is active.':
      'Non. C\'est une démo visuelle. Chaque pseudo, verdict et compteur de ce panneau est généré dans votre navigateur à partir d\'une liste de mots fixe — aucune requête n\'est envoyée, aucun proxy n\'est touché, et aucun de ces résultats n\'est réel. La console réelle n\'existe qu\'à l\'intérieur de VoidTag, une fois une clé active.',
    'Do I need my own proxies?': 'Faut-il mes propres proxies ?',
    'Yes. VOIDTAG is bring-your-own-pool by design. You paste a list or point at an API that returns one, and the engine runs your lanes over it. We do not operate, resell or rotate a shared pool, which is why a 512-lane tier is cheap and why your throughput depends on what you feed it.':
      'Oui. VOIDTAG est BYOP par conception. Vous collez une liste ou pointez une API qui en renvoie une, et le moteur fait tourner vos lanes dessus. Nous n\'exploitons, ne revendons et ne faisons jamais tourner de pool partagé : c\'est pour ça qu\'un palier à 512 lanes reste bon marché et que votre débit dépend de ce que vous fournissez.',
    'How is a handle marked OPEN?': 'Comment un handle est-il marqué OPEN ?',
    'Only when the response body parses as JSON and contains taken:false. A timeout, a challenge page, a truncated body, a proxy that closes the tunnel — each one has its own status and none of them can produce a hit. It is slower than guessing and it never invents a username.':
      'Uniquement quand le corps de la réponse se parse en JSON et contient taken:false. Un timeout, une page de challenge, un corps tronqué, un proxy qui ferme le tunnel — chacun a son propre statut et aucun ne peut produire un hit. C\'est plus lent que deviner et ça n\'invente jamais un pseudo.',
    'What happens when a key is bound to my account?': 'Que se passe-t-il quand une clé est liée à mon compte ?',
    'The first account that activates a key owns it permanently. It shows up in your vault with the full string, the plan, the lane cap, the expiry and today\'s counter. Change browser, change machine, come back in a year — sign in and it is there.':
      'Le premier compte qui active une clé la possède définitivement. Elle apparaît dans votre coffre avec la chaîne complète, l\'offre, le plafond de lanes, l\'expiration et le compteur du jour. Changez de navigateur, de machine, revenez dans un an — connectez-vous, elle est là.',
    'Can someone else use my key?': 'Quelqu\'un d\'autre peut-il utiliser ma clé ?',
    'No. Activation binds the key to one Discord account and the server refuses every other account with BOUND_TO_OTHER. Sharing it does not extend anyone\'s access; it just locks them out.':
      'Non. L\'activation lie la clé à un seul compte Discord et le serveur refuse tous les autres avec BOUND_TO_OTHER. La partager ne prolonge l\'accès de personne ; ça les verrouille dehors, c\'est tout.',
    'How does payment work, exactly?': 'Comment fonctionne le paiement, exactement ?',
    'You pick a tier, the server creates an order with a reference, and PayPal handles the payment. The reference travels with the transaction. When PayPal notifies the server, the amount and currency are checked against the plan before a key is created — a mismatched or unverified notification issues nothing.':
      'Vous choisissez un palier, le serveur crée une commande avec une référence, et PayPal gère le paiement. La référence voyage avec la transaction. Quand PayPal notifie le serveur, le montant et la devise sont vérifiés contre l\'offre avant qu\'une clé soit créée — une notification non vérifiée ou d\'un montant différent n\'émet rien.',
    'What if my payment goes through but no key appears?': 'Et si mon paiement passe mais qu\'aucune clé n\'apparaît ?',
    'Open a ticket in Discord with the transaction id. The order lookup takes a minute and the key is issued or refunded from there. Nothing is lost: every notification is logged with its verification result.':
      'Ouvrez un ticket sur Discord avec l\'id de transaction. La recherche de commande prend une minute et la clé est émise ou remboursée à partir de là. Rien n\'est perdu : chaque notification est journalisée avec son résultat de vérification.',
    'Which currencies and methods are accepted?': 'Quelles devises et quels moyens sont acceptés ?',
    'PayPal in euros. A PayPal balance, a linked bank or any card PayPal accepts. VOIDTAG never sees a card number and does not store payment details.':
      'PayPal en euros. Un solde PayPal, une banque liée ou n\'importe quelle carte acceptée par PayPal. VOIDTAG ne voit jamais un numéro de carte et ne stocke aucun détail de paiement.',
    'Will my plan expire mid-run?': 'Mon offre peut-elle expirer en plein run ?',
    'A run stops when the plan expires; it does not silently downgrade your lanes. The vault always shows the exact expiry timestamp in your local time, and the engine re-checks it server side on every call.':
      'Un run s\'arrête quand l\'offre expire ; il ne rétrograde pas vos lanes en silence. Le coffre affiche toujours l\'horodatage exact de l\'expiration dans votre heure locale, et le moteur la revérifie côté serveur à chaque appel.',
    'Is any of this against Discord\'s terms?': 'Tout ceci est-il contraire aux conditions de Discord ?',
    'VoidTag reads a public endpoint the Discord client itself calls. It does not create accounts, does not log in, does not touch anyone\'s data, and cannot claim a handle for you — you still take the name in Discord yourself. Whether and how you use the results is your call.':
      'VoidTag lit un endpoint public que le client Discord lui-même appelle. Il ne crée pas de comptes, ne se connecte pas, ne touche aux données de personne, et ne peut pas réclamer un pseudo pour vous — vous prenez toujours le nom vous-même dans Discord. L\'usage que vous faites des résultats vous appartient.',

    /* ------------------------------------------------------------- discord */
    'Community': 'Communauté',
    'The server is the storefront.': 'Le serveur est la boutique.',
    'Keys are issued there, support happens there, and the drop channel posts restocks before anywhere else.':
      'Les clés y sont émises, le support y vit, et le salon des drops poste les réapprovisionnements avant tout le monde.',
    'invite open': 'invitation ouverte',
    'Open to everyone. Buying a tier gets you the VIP role, the private lane pool and a direct line to whoever is awake at the bench.':
      'Ouvert à tous. Acheter un palier vous donne le rôle VIP, le pool de lanes privé et une ligne directe avec celui qui est éveillé au banc.',
    'Join the server': 'Rejoindre le serveur',
    'Install the app': 'Installer l\'app',
    'gate uptime target': 'objectif de disponibilité',
    'max lanes, lifetime': 'lanes max, à vie',
    'typical key ticket reply': 'délai typique ticket clé',
    'Inside': 'À l\'intérieur',
    'Channels worth pinning': 'Les salons à épingler',
    'Low-space hits': 'Hits en espace rare',
    'Handles found with three or four characters get posted before the restock thread moves.':
      'Les handles de trois ou quatre caractères sont postés avant que le fil de restock bouge.',
    'Pool tips': 'Conseils pool',
    'Which host ranges survive a rate limit, and which ones hand back a challenge page in ten minutes.':
      'Quelles plages d\'hôtes survivent à un rate limit, et lesquelles renvoient une page de challenge en dix minutes.',
    'Key tickets': 'Tickets de clé',
    'Lost access, an expired plan, a payment that landed without a key — one ticket, one thread.':
      'Accès perdu, offre expirée, paiement passé sans clé — un ticket, un fil.',
    'Bot': 'Bot',
    'Commands your account can use': 'Les commandes de votre compte',
    'Command': 'Commande',
    'Does': 'Effet',
    'Where': 'Où',
    'DMs your active key, plan and expiry.': 'Envoie en DM votre clé active, l\'offre et l\'expiration.',
    'Today\'s checks, hits and lane usage.': 'Les vérifications du jour, les hits et l\'usage des lanes.',
    'Runs a health pass on the proxies you saved.': 'Lance un test de santé sur les proxies enregistrés.',
    'Binds a key bought outside the site.': 'Lie une clé achetée hors du site.',
    'any channel': 'tout salon',
    'VIP only': 'VIP seulement',

    /* -------------------------------------------------------------- footer */
    'Handle intelligence for people who would rather find the name than fight over it.':
      'Intelligence de pseudos pour ceux qui préfèrent trouver le nom plutôt que se battre pour.',
    'Product': 'Produit',
    'Bot commands': 'Commandes du bot',
    'Checkout': 'Paiement',
    'Payments are processed by PayPal. VOIDTAG never sees a card number.':
      'Les paiements passent par PayPal. VOIDTAG ne voit jamais un numéro de carte.',

    /* -------------------------------------------------------------- drawer */
    'What signing in gives you': 'Ce que la connexion vous donne',
    'Your key, plan and counter — restored on any device.': 'Votre clé, l\'offre et le compteur — restaurés sur n\'importe quel appareil.',
    'One binding per Discord account. Nobody can take the key from you.':
      'Une liaison par compte Discord. Personne ne peut vous prendre la clé.',
    'The gate opens the moment a key is active.': 'La porte s\'ouvre dès qu\'une clé est active.',
    'We ask for': 'Nous demandons',
    'and': 'et',
    '— that second one installs the app on your account and puts you in the server. Discord draws the consent screen; we never see a password.':
      '— la seconde installe l\'app sur votre compte et vous met dans le serveur. Discord affiche l\'écran de consentement ; nous ne voyons jamais un mot de passe.',
    'Key vault': 'Coffre à clés',
    'active': 'active',
    'Copy': 'Copier',
    'plan': 'offre',
    'lanes': 'lanes',
    'expires': 'expire',
    'checks today': 'vérifs du jour',
    'Binding is permanent. Keep the string somewhere safe — it is also here, forever.':
      'La liaison est permanente. Gardez la chaîne quelque part de sûr — elle est aussi ici, pour toujours.',
    'Adds VOIDTAG to your account and the server in one pass.':
      'Ajoute VOIDTAG à votre compte et au serveur en une passe.',
    'Install': 'Installer',

    /* -------------------------------------------------------------- titles */
    'VoidTag — checker': 'VoidTag — checker',
    'VOIDTAG — Discord handle intelligence': 'VOIDTAG — intelligence de pseudos Discord',
    'Pricing — VOIDTAG': 'Tarifs — VOIDTAG',
    'Docs — VOIDTAG': 'Docs — VOIDTAG',
    'FAQ — VOIDTAG': 'FAQ — VOIDTAG',
    'Discord — VOIDTAG': 'Discord — VOIDTAG',

    /* app.js writes these with a hyphen, so both spellings are covered. */
    'VoidTag - checker': 'VoidTag — checker',
    'VOIDTAG - Discord handle intelligence': 'VOIDTAG — intelligence de pseudos Discord',
    'Pricing - VOIDTAG': 'Tarifs — VOIDTAG',
    'Docs - VOIDTAG': 'Docs — VOIDTAG',
    'FAQ - VOIDTAG': 'FAQ — VOIDTAG',
    'Discord - VOIDTAG': 'Discord — VOIDTAG',
    'Privacy - VOIDTAG': 'Confidentialité — VOIDTAG',

    /* -------------------------------------------------------------- privacy */
    'Privacy': 'Confidentialité',
    'Privacy, in plain words.': 'La confidentialité, en clair.',
    'Legal': 'Mentions légales',

    /* ------------------------------------------------------------ bot table */
    'Posts the site link and the invite. The domain lives in one place, so it can never drift.':
      'Publie le lien du site et l\'invitation. Le domaine n\'existe qu\'à un seul endroit, il ne peut pas se désynchroniser.',
    'DMs your active key, plan and expiry. Nobody else in the channel sees it.':
      'Envoie en MP votre clé active, le plan et l\'expiration. Personne d\'autre dans le salon ne la voit.',
    'Every key bound to your account — and only yours. The bot has no route that lists somebody else\'s.':
      'Toutes les clés liées à votre compte — et seulement les vôtres. Le bot n\'a aucune route qui liste celles d\'un autre.',
    'Today\'s checks, hits and lane usage, read from the same database the site uses.':
      'Les vérifications, trouvailles et lanes du jour, lues dans la même base que le site.',
    'Binds a key bought outside the site to your account. Permanent, first use wins.':
      'Lie à votre compte une clé achetée ailleurs. Définitif, le premier usage gagne.',

    /* ------------------------------------------------------------ checkout */
    'Checkout': 'Paiement',
    'Checkout — VOIDTAG': 'Paiement — VOIDTAG',
    'Finish the payment.': 'Finaliser le paiement.',
    'One order, one reference. The key lands on this account the moment the payment verifies — no email, no form, no waiting for a human.':
      'Une commande, une référence. La clé arrive sur ce compte dès que le paiement est vérifié — pas d\'e-mail, pas de formulaire, pas d\'attente d\'un humain.',
    'Plan': 'Offre',
    'Price': 'Prix',
    'Reference': 'Référence',
    'Expires in': 'Expire dans',
    'Send the amount below to the address below. Any amount that differs by more than a few litoshis cannot be matched to your order.':
      'Envoyez le montant ci-dessous à l\'adresse ci-dessous. Un montant qui diffère de plus de quelques litoshis ne peut pas être rattaché à votre commande.',
    'You will be handed to PayPal to finish, then brought back here. The key appears in your vault as soon as the payment is confirmed.':
      'Vous serez remis à PayPal pour terminer, puis ramené ici. La clé apparaît dans votre coffre dès que le paiement est confirmé.',
    'created on PayPal': 'créée sur PayPal',
    'Amount to send': 'Montant à envoyer',
    'Litecoin address': 'Adresse Litecoin',
    'Copy amount': 'Copier le montant',
    'Copy address': 'Copier l\'adresse',
    'Copied': 'Copié',
    'I have paid — check now': 'J\'ai payé — vérifier',
    'Paid — key issued': 'Payé — clé émise',
    'Invoice closed': 'Facture fermée',
    'Waiting for the payment…': 'En attente du paiement…',
    'Opening the invoice…': 'Ouverture de la facture…',
    'Reading the chain…': 'Lecture de la chaîne…',
    'Sign in with Discord to open a checkout. The key binds to that account, permanently.':
      'Connectez-vous avec Discord pour ouvrir un paiement. La clé se lie à ce compte, définitivement.',
    'Why Litecoin': 'Pourquoi Litecoin',
    'Why PayPal': 'Pourquoi PayPal',
    'Two ways to pay': 'Deux façons de payer',
    'Litecoin to one address, or PayPal on their own page. Neither hands this server a card number.':
      'Litecoin vers une adresse, ou PayPal sur leur propre page. Ni l\'un ni l\'autre ne transmet un numéro de carte à ce serveur.',
    'Card or balance, handled entirely by them. This server stores an order reference and nothing else.':
      'Carte ou solde, entièrement géré par eux. Ce serveur ne garde qu\'une référence de commande, rien d\'autre.',
    'Opens on Discord.': 'S\'ouvre sur Discord.',
    'No card processor holding your details, no account to create, fees measured in cents. The address is watched, never touched.':
      'Aucun processeur de carte qui garde vos informations, aucun compte à créer, des frais en centimes. L\'adresse est surveillée, jamais touchée.',
    'What you get': 'Ce que vous obtenez',
    'A key in your vault the moment the transaction is visible. Same key opens the engine, the API and every lane.':
      'Une clé dans votre coffre dès que la transaction est visible. La même clé ouvre le moteur, l\'API et chaque lane.',
    'If anything stalls': 'Si quelque chose bloque',
    'Open a ticket on the Discord with your reference. The operator can read the chain and settle it by hand.':
      'Ouvrez un ticket sur le Discord avec votre référence. L\'opérateur peut lire la chaîne et régler à la main.',
    'Payment confirmed. Your key is in the vault.': 'Paiement confirmé. Votre clé est dans le coffre.',
    'Payment confirmed — your key is in the vault': 'Paiement confirmé — votre clé est dans le coffre',
    'Transaction seen — waiting for a confirmation.': 'Transaction vue — en attente d\'une confirmation.',
    'This invoice expired before the payment arrived. Open a new one from the pricing page.':
      'Cette facture a expiré avant l\'arrivée du paiement. Ouvrez-en une nouvelle depuis la page des tarifs.',
    'This invoice was closed.': 'Cette facture a été fermée.',
    'Nothing matching yet. A Litecoin send usually shows within a minute.':
      'Rien pour l\'instant. Un envoi Litecoin apparaît généralement en moins d\'une minute.',
    'Card checkout is closed — orders are taken on the Discord.':
      'Le paiement par carte est fermé — les commandes se font sur le Discord.',
    'Checkout needs the API running. Start the server, then reload this page.':
      'Le paiement nécessite l\'API. Démarrez le serveur, puis rechargez cette page.',
    'Checkout runs on Litecoin': 'Le paiement se fait en Litecoin',
    'One address, one exact amount. Nothing is stored here.':
      'Une adresse, un montant exact. Rien n\'est stocké ici.',
    'The amount identifies your order — nothing to type':
      'Le montant identifie votre commande — rien à saisir',
    'Key lands in your vault the moment the chain shows the payment':
      'La clé arrive dans votre coffre dès que la chaîne montre le paiement',
    'No processor, no card details, no chargeback':
      'Aucun processeur, aucune donnée de carte, aucun rétrofacturation',
    'Checkout runs on PayPal': 'Le paiement se fait via PayPal',
    'Card or balance. Nothing is stored here.': 'Carte ou solde. Rien n\'est stocké ici.',
    'Orders are handled on Discord': 'Les commandes passent par Discord',
    'Open a ticket, the operator mints the key.':
      'Ouvrez un ticket, l\'opérateur frappe la clé.',
    'Payment arranged directly with the operator': 'Paiement arrangé directement avec l\'opérateur',
    'Key bound to your account when it is issued': 'Clé liée à votre compte à l\'émission',
    'Fastest route while card checkout is closed': 'La voie la plus rapide tant que le paiement carte est fermé',
    'Buy on Discord': 'Acheter sur Discord',
    'Pay with': 'Payer avec',
    'Card or PayPal balance': 'Carte ou solde PayPal',
    'Continue to PayPal': 'Continuer vers PayPal',
    'Opens in this tab.': 'S\'ouvre dans cet onglet.',
    'on PayPal': 'sur PayPal',
    'You finish on PayPal\'s page, in their domain. The key is minted on your account here the moment the transaction verifies — nothing to send by hand.':
      'Vous terminez sur la page de PayPal, sur leur domaine. La clé est frappée sur votre compte ici dès que la transaction est vérifiée — rien à envoyer à la main.',
    'Pay in Litecoin or on PayPal': 'Payer en Litecoin ou via PayPal',
    'Both rails are open. You pick on the checkout page.':
      'Les deux rails sont ouverts. Vous choisissez sur la page de paiement.',
    'Litecoin — one address, one exact amount, no account':
      'Litecoin — une adresse, un montant exact, aucun compte',
    'PayPal — card or balance, handled entirely on their page':
      'PayPal — carte ou solde, entièrement géré sur leur page',
    'Key lands in your vault the moment the payment verifies':
      'La clé arrive dans votre coffre dès que le paiement est vérifié',
    'Payments settle in Litecoin or on PayPal. VOIDTAG never sees a card number.':
      'Les paiements se règlent en Litecoin ou via PayPal. VOIDTAG ne voit jamais un numéro de carte.',
    'Litecoin checkout is closed right now — use PayPal or the Discord.':
      'Le paiement Litecoin est fermé pour l\'instant — utilisez PayPal ou le Discord.',
    'Open a ticket on Discord': 'Ouvrir un ticket sur Discord',
    'on Discord': 'sur le Discord',
    'PayPal is settled with the operator on the Discord. Nothing here takes a card, and no PayPal page opens from this server.':
      'PayPal se règle avec l\'opérateur sur le Discord. Rien ici n\'accepte de carte, et aucune page PayPal ne s\'ouvre depuis ce serveur.',
    'A ticket on the server, the operator reads the payment, and the key is minted on your account. Fastest route while the card rail is not connected.':
      'Un ticket sur le serveur, l\'opérateur lit le paiement, et la clé est frappée sur votre compte. La voie la plus rapide tant que le rail carte n\'est pas connecté.',
    'Payments settle in Litecoin. VOIDTAG never sees a card number.':
      'Les paiements se règlent en Litecoin. VOIDTAG ne voit jamais un numéro de carte.',
    'Payments are processed by PayPal. VOIDTAG never sees a card number.':
      'Les paiements passent par PayPal. VOIDTAG ne voit jamais un numéro de carte.',
    'Orders are arranged on the Discord. VOIDTAG never sees a card number.':
      'Les commandes se règlent sur le Discord. VOIDTAG ne voit jamais un numéro de carte.',
    'Could not open the invoice (': 'Impossible d\'ouvrir la facture (',

    /* ---- checkout: chain proof */
    'Sent already? Paste the transaction id':
      'Déjà envoyé ? Collez l\'identifiant de transaction',
    '64 hex characters, from your wallet':
      '64 caractères hexadécimaux, depuis votre portefeuille',
    'Litecoin transaction id': 'Identifiant de transaction Litecoin',
    'Verify': 'Vérifier',
    'Exactly this amount, so the payment matches your order.':
      'Exactement ce montant, pour que le paiement corresponde à votre commande.',
    'Amount to send': 'Montant à envoyer',
    'Paid — key issued': 'Payé — clé émise',
    'Payment confirmed. Your key is in the vault.':
      'Paiement confirmé. Votre clé est dans le coffre.',
    'Invoice closed': 'Facture fermée',
    'Transaction seen — waiting for a confirmation.':
      'Transaction vue — en attente d\'une confirmation.',
    'Waiting for PayPal to report the payment…':
      'En attente du retour de PayPal…',
    'That is not a transaction id — 64 hexadecimal characters, no spaces.':
      'Ce n\'est pas un identifiant de transaction — 64 caractères hexadécimaux, sans espaces.',
    'Reading the transaction…': 'Lecture de la transaction…',
    'Confirmed on chain. The key is in your vault.':
      'Confirmé sur la chaîne. La clé est dans votre coffre.',
    'Seen in the mempool. Waiting for the first confirmation — usually a few minutes.':
      'Vue dans le mempool. En attente de la première confirmation — quelques minutes en général.',
    'That transaction paid a different amount. It cannot be matched to this invoice.':
      'Cette transaction a payé un autre montant. Elle ne peut pas être rattachée à cette facture.',
    'That transaction did not pay the address on this invoice.':
      'Cette transaction n\'a pas payé l\'adresse de cette facture.',
    'That transaction already settled another order. One payment, one key.':
      'Cette transaction a déjà réglé une autre commande. Un paiement, une clé.',
    'No transaction with that id is on the network yet. Give it a minute, then verify again.':
      'Aucune transaction avec cet identifiant sur le réseau pour l\'instant. Laissez passer une minute, puis vérifiez à nouveau.',
    'The explorer is not answering. The invoice keeps polling — try again shortly.':
      'L\'explorateur ne répond pas. La facture continue de sonder — réessayez dans un instant.',
    'That is not a valid transaction id.': 'Cet identifiant de transaction n\'est pas valide.',
    'Nothing to confirm yet. The invoice keeps polling every five seconds.':
      'Rien à confirmer pour l\'instant. La facture sonde toutes les cinq secondes.',
    'Could not reach the server.': 'Serveur injoignable.',
    'Could not reach the chain. Try again.': 'Chaîne injoignable. Réessayez.',
    'Nothing matching yet. A Litecoin send usually shows within a minute.':
      'Rien ne correspond encore. Un envoi Litecoin apparaît en général en moins d\'une minute.',
    'Reading the chain…': 'Lecture de la chaîne…',
    'PayPal opens with this exact amount already filled in. The key is minted on your account here the moment PayPal reports the payment — nothing to type by hand.':
      'PayPal s\'ouvre avec ce montant exact déjà rempli. La clé est frappée sur votre compte dès que PayPal signale le paiement — rien à saisir à la main.',

    /* ---- owner panel */
    'Owner': 'Propriétaire',
    'The shop floor.': 'Le plancher de la boutique.',
    'Owner panel': 'Panneau propriétaire',
    'Refresh': 'Rafraîchir',
    'Visits today': 'Visites aujourd\'hui',
    'last 7 days': '7 derniers jours',
    'Accounts': 'Comptes',
    'new today': 'nouveaux aujourd\'hui',
    'Active keys': 'Clés actives',
    'issued all time': 'émises au total',
    'Revenue': 'Recettes',
    'paid orders': 'commandes payées',
    'Orders': 'Commandes',
    'Ref': 'Réf',
    'Plan': 'Formule',
    'Amount': 'Montant',
    'Rail': 'Rail',
    'Status': 'Statut',
    'When': 'Quand',
    'Newest accounts': 'Derniers comptes',
    'Account': 'Compte',
    'Id': 'Id',
    'Joined': 'Inscrit',
    'Last seen': 'Vu pour la dernière fois',
    'Last keys issued': 'Dernières clés émises',
    'Key': 'Clé',
    'Expires': 'Expire',
    'Where people go': 'Où vont les gens',
    'View': 'Vue',
    'Visits (7d)': 'Visites (7j)',
    'Issue a key': 'Émettre une clé',
    'Discord id': 'Id Discord',
    'Issue key': 'Émettre la clé',
    'Revoke a key': 'Révoquer une clé',
    'Revoke': 'Révoquer',
    'Loading…': 'Chargement…',
    'No orders yet.': 'Aucune commande pour l\'instant.',
    'No accounts yet.': 'Aucun compte pour l\'instant.',
    'No keys issued yet.': 'Aucune clé émise pour l\'instant.',
    'No visits recorded yet.': 'Aucune visite enregistrée pour l\'instant.',
    'Could not read the summary.': 'Impossible de lire le résumé.',
    'That page belongs to the owner': 'Cette page appartient au propriétaire',
    'Sign in with Discord to open the owner panel':
      'Connecte-toi avec Discord pour ouvrir le panneau propriétaire',
    'A Discord id is 17 to 20 digits.': 'Un id Discord fait 17 à 20 chiffres.',
    'That account already claimed a free key.':
      'Ce compte a déjà réclamé une clé gratuite.',
    'Issuing…': 'Émission…',
    'Revoking…': 'Révocation…',
    'Paste a key first.': 'Collez d\'abord une clé.',
    'Issued. Expires {d}': 'Émise. Expire le {d}',
    'Not issued ({e}).': 'Non émise ({e}).',
    'Not revoked ({e}).': 'Non révoquée ({e}).',
    'revoked': 'révoquée',
    'pending': 'en attente',
    'paid': 'payée',
    'owner': 'propriétaire',

    '# returns the three formats above': '# renvoie les trois formats ci-dessus'
  };

  var EN = {};

  function normalise(s) { return String(s).replace(/\s+/g, ' ').trim(); }

  var origin = new WeakMap();          /* text node → original English string */
  var lang = (function () {
    try {
      var v = localStorage.getItem(STORE);
      if (v === 'fr' || v === 'en') return v;
      var nav = (navigator.language || 'en').toLowerCase();
      return nav.indexOf('fr') === 0 ? 'fr' : 'en';
    } catch (e) { return 'en'; }
  })();

  function swap(node, target) {
    if (node.nodeType !== 3) return;

    /* A node whose text was rewritten by script (a price, an order amount, a
       status line) must be translated from what it says now, not from what it
       said the first time the walker saw it. `out` remembers the last string
       this function wrote, so anything different is a fresh English source. */
    var rec = origin.get(node);
    var current = node.nodeValue;
    if (!rec) {
      rec = { src: current, out: null };
      origin.set(node, rec);
    } else if (rec.out !== null && current !== rec.out) {
      rec.src = current;
      rec.out = null;
    }

    var key = normalise(rec.src);
    if (!key) return;
    var next = lang === 'fr' && FR[key] ? FR[key] : key;
    /* Preserve the wrapping whitespace the markup used for inline runs. */
    var lead = /^\s*/.exec(rec.src)[0];
    var tail = /\s*$/.exec(rec.src)[0];
    var out = lead + next + tail;
    if (node.nodeValue !== out) node.nodeValue = out;
    rec.out = out;
  }

  function walk(node) {
    for (var n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) swap(n, null);
      else if (n.nodeType === 1 && !SKIP[n.tagName]) walk(n);
    }
  }

  /* A paragraph with inline emphasis, a link, a bold term — its text is split
     across several nodes, so a string-keyed dictionary cannot reach it. Those
     blocks carry their French as whole HTML in data-fr and are swapped as one
     unit; the English is kept in a WeakMap for the way back. */
  var richOrigin = new WeakMap();

  function richBlocks(root) {
    if (!root || !root.querySelectorAll) return;
    var list = root.querySelectorAll('[data-fr]');
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (!richOrigin.has(el)) richOrigin.set(el, el.innerHTML);
      var want = lang === 'fr' ? el.getAttribute('data-fr') : richOrigin.get(el);
      if (el.innerHTML !== want) el.innerHTML = want;
    }
  }

  function apply(root) {
    richBlocks(root || document.body);
    walk(root || document.body);
    /* Placeholders carry a format, not copy — only the pool hint has words. */
    document.documentElement.lang = lang;
    document.documentElement.setAttribute('data-lang', lang);
    paintToggle();
  }

  function paintToggle() {
    var box = document.getElementById('lang');
    if (!box) return;
    var btns = box.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-lang') === lang;
      btns[i].classList.toggle('on', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var ink = box.querySelector('.lang-ink');
    var cur = box.querySelector('button.on');
    if (ink && cur) {
      ink.style.width = cur.offsetWidth + 'px';
      ink.style.transform = 'translate3d(' + cur.offsetLeft + 'px,0,0)';
      ink.classList.add('ready');
    }
  }

  function set(next) {
    if (next !== 'en' && next !== 'fr') return;
    if (next === lang) return;
    lang = next;
    try { localStorage.setItem(STORE, lang); } catch (e) { /* private mode */ }
    apply(document.body);
    document.dispatchEvent(new CustomEvent('vt:lang', { detail: { lang: lang } }));
  }

  /* JS-side lookups. The DOM pass covers rendered copy; this is for strings
     that never reach a text node — document titles, aria labels, toasts. */
  function t(en) {
    if (lang !== 'fr') return en;
    return FR[normalise(en)] || en;
  }

  window.I18N = {
    get lang() { return lang; },
    set: set,
    apply: apply,
    t: t,
    normalise: normalise
  };

  function boot() {
    apply(document.body);
    var box = document.getElementById('lang');
    if (box) {
      box.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-lang]');
        if (b) set(b.getAttribute('data-lang'));
      });
    }
    window.addEventListener('resize', paintToggle, { passive: true });
    /* JS-rendered copy (prices, plans) formats on its own — re-run it once the
       stored language is known, then translate whatever it just wrote. */
    document.dispatchEvent(new CustomEvent('vt:lang', { detail: { lang: lang, boot: true } }));
    apply(document.body);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
