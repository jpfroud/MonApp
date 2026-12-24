# Runbook exploitation — MonApp

La recette locale utilise un processus Node et un fichier SQLite en mode WAL. La préproduction partagée et la production restent à configurer.

## Configuration locale

`pnpm start` sert `dist/` et les API. `PORT` vaut `4173`, `HOST` vaut `127.0.0.1` et `MONAPP_DB` vise `.local/monapp.sqlite` par défaut. Les tests démarrent leurs propres bases et serveurs. Pour arrêter l’instance locale, utiliser `Ctrl+C` dans son terminal.

Les images importées depuis l’app sont intégrées au tableau. L’application refuse les nouvelles URL d’images distantes. Le stockage actuel est conçu pour une seule instance applicative sur un volume local. Avant un accès partagé, définir le volume persistant, les plafonds de stockage et la rotation des historiques, vérifier TLS et la politique d’identité, puis activer `MONAPP_SECURE_COOKIES=1`. Le partage direct par adresse est réservé au mode local avec identités de test. En mode cookie sécurisé, utiliser des invitations à usage unique.

Le serveur regroupe par défaut les modifications WebSocket individuelles de texte ou de position des notes à la racine dans les salles d’au moins 24 connexions. Il suspend le regroupement pendant une présentation partagée, un atelier privé ou une session en sous-groupes. Il vérifie la session, les droits et la preuve SSO requise pour chaque écriture. SQLite garde `WAL/FULL` et le serveur confirme les opérations après la validation de la transaction. Pour revenir aux écritures unitaires, définir `MONAPP_CANVAS_WRITE_BATCHING=0` et redémarrer le service. Retirer cette variable puis redémarrer rétablit le regroupement sans migration.

Les membres d’un tableau voient qui a réagi à un post-it. `MONAPP_STICKY_REACTION_NAMES=0` retire ces noms au prochain démarrage ; les réactions et leurs nombres restent.

`MONAPP_DEFAULT_LANGUAGE` fixe la langue de repli, par exemple `en`. Elle sert quand la personne n’a rien choisi et que son navigateur ne demande aucune langue offerte. Sans ce réglage, c’est le français. Une valeur qui n’est pas un code de langue arrête le démarrage ; une langue absente de l’installation laisse le français. Une langue encore inachevée posée ici s’affiche d’office, avec du français dedans : à éviter tant que la liste dit « in progress ».

## Installer le paquet de livraison

Vérifier l’inventaire SHA-256 de `monapp-production`, puis installer ses dépendances avec `pnpm install --prod --frozen-lockfile --ignore-scripts`. Le paquet contient `dist`, `server`, les scripts de sauvegarde et de contrôle du retour arrière ainsi que les fichiers pnpm. Lancer la CLI avec `NODE_ENV=production`, `MONAPP_DB` sur le volume persistant et l’écoute sur l’interface privée du proxy. Le contrôle `runtime-package` de la CI vérifie le paquet depuis un dossier vierge, le lance et exerce les scripts livrés.

Sur le Windows de recette, le paquet `733b765d` et sa copie portable sont qualifiés avec Node.js 24.22.3 x64. La copie utilise des fichiers de dépendances ordinaires avec les mêmes entrées pnpm verrouillées que le paquet. Son inventaire SHA‑256 est livré à côté du dossier d’exécution. Le démarrage local avec `node server/index.mjs` utilise ces dépendances sans nouvelle installation. La recette inscrit un compte synthétique, confirme une note WebSocket, la retrouve dans la sauvegarde et exerce les deux contrôles de retour. [Inventaire portable](../../.local/recette-paquet-portable-t201-inventaire-reprise.log) · [Vérification locale](../../.local/recette-paquet-portable-t201-runtime-reprise.log)

La recette de transport relit les 11 078 empreintes dans le dossier d’origine et dans la copie locale renommée. Elle redémarre le processus sur la sauvegarde et retrouve la session d’origine. Une écriture WebSocket amène la copie à la révision 2 tandis que la base d’origine reste à la révision 1. La cohérence SQLite est vérifiée des deux côtés. La recette partagée doit répéter les contrôles sur le poste cible et avec son accès TLS. [Transport et restauration](../../.local/recette-transport-local-t201-avec-restauration.log)

Configurer `MONAPP_PUBLIC_ORIGIN` avec l’origine HTTPS canonique de l’installation. Inclure le port uniquement s’il diffère de 443. Le proxy termine TLS, conserve l’en-tête `Host` et transmet `Origin` et la mise à niveau WebSocket. L’API et WebSocket contrôlent l’hôte et l’origine déclarée. Un client natif peut omettre `Origin` et conserve l’obligation d’utiliser l’hôte public. Les en-têtes d’hôte et de schéma transmis par un proxy restent hors de la décision d’origine.

Pour appliquer les limites de connexion par adresse client derrière le proxy, configurer `MONAPP_TRUSTED_PROXY_IPS` avec les adresses IP exactes des pairs immédiats, séparées par une virgule. Le proxy remplace `X-Forwarded-For` par l’adresse client vérifiée et retire `Forwarded` et `X-Real-IP`. Sans adresse client unique et valide fournie par un pair autorisé, les limites utilisent l’adresse de la connexion au serveur. Protéger l’accès direct à l’interface privée du serveur. [Contrôles HTTP, WebSocket et identité](../../.local/recette-origine-publique.log)

Pour ouvrir la lecture par lien visiteur sur les tableaux personnels, configurer `MONAPP_VISITOR_LINKS=1` avec l’origine HTTPS canonique et `MONAPP_SECURE_COOKIES=1`. Le propriétaire peut donner un lien pour une durée ou jusqu’à une date, un an au plus, et le retirer depuis **Partager**. Sur le tableau d’une organisation, la durée reste sous le maximum de celle-ci, sept jours au départ. Avec la connexion obligatoire, une installation de plus est nécessaire : [les trois gestes](administration-avancee.md#ouvrir-les-visiteurs-sous-connexion-obligatoire). Le retrait, l’expiration, le transfert et l’archivage ferment les sessions visiteur correspondantes. Le contrôle local vérifie le refus intersite et la séparation du cookie de membre. [Recette visiteurs](../../.local/recette-visiteurs-entete-corrige.log)

Le propriétaire retrouve l’adresse du lien à chaque ouverture de **Partager**. Elle n’est jamais enregistrée : le serveur la recalcule avec une clé qu’il crée au premier lien, dans le fichier `<base>.visitor-link-key`, à côté de la base et lisible par son seul compte. La sauvegarde ne l’emporte pas, pour qu’une copie de la base ne donne aucun lien. Il n’y a rien à gérer : si ce fichier manque, après une restauration par exemple, les liens en service continuent d’ouvrir et la fenêtre propose d’en créer un nouveau pour pouvoir le copier. Ne pas joindre ce fichier à une copie de la base confiée à quelqu’un. S’il a pu être lu avec la base : retirer les liens en service, arrêter l’instance, supprimer le fichier, relancer. Le serveur garde la clé en mémoire et une clé neuve ne ferme pas les liens déjà donnés : les deux étapes comptent.

Le modèle OpenShift standard active cette option par défaut depuis le 24 décembre 2026. Le serveur seul, hors du modèle, la garde éteinte. Après la mise à jour du Deployment, créer un lien sur un tableau personnel, vérifier la lecture dans une fenêtre sans session membre, retirer le lien et vérifier que l’accès est fermé. Pour désactiver l’option à l’échelle du projet, rendre et appliquer le modèle avec `-p MONAPP_VISITOR_LINKS=0 -p MONAPP_VISITOR_CONTRIBUTION=0`. Révoquer les liens à retirer durablement avant cette désactivation, car les liens encore valides restent enregistrés. [Modèle OpenShift](../../openshift/README.md#paramètres-du-projet)

Le propriétaire peut exiger une phrase secrète de 12 caractères visibles au moins et de 256 octets UTF‑8 au plus. Transmettre la phrase séparément. Le serveur garde un sel aléatoire et une empreinte scrypt et vérifie la phrase exacte, espaces compris. Deux dérivations peuvent se dérouler en même temps et les tentatives sont limitées par source et par lien. Le retrait et la recréation donnent un nouveau lien et ferment les sessions de l’ancien. Un paquet qui précède le format protégé sert les liens ordinaires et refuse les liens protégés. Reprendre un paquet compatible pour rétablir ces visites. [Paramètres scrypt](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt) · [Banc de retour](../../.local/recette-retour-lien-protege-runtime.json)

`MONAPP_VERSION_EMBEDS=1` active la publication d’une version nommée d’un tableau personnel, avec `MONAPP_PUBLIC_ORIGIN` en HTTPS et `MONAPP_SECURE_COOKIES=1`. Le propriétaire choisit l’origine HTTPS parente dans l’aperçu de la version. Le proxy préserve la politique `Content-Security-Policy`, `Cache-Control: no-store` et `Referrer-Policy` propres à `/embed/`. Garder les en-têtes `Authorization` hors des journaux de `/api/embeds/`. Le retrait invalide les nouvelles lectures et le lecteur en ligne vérifie son accès toutes les huit secondes. Tester les sites parent autorisé et refusé avec le même paquet avant d’activer l’option sur une installation partagée. [Politique de cadrage](https://www.w3.org/TR/CSP3/#directive-frame-ancestors)

`MONAPP_LIVE_BOARD_EMBEDS=1` active séparément l’intégration du tableau personnel courant en lecture seule, avec la même origine publique HTTPS et les cookies sécurisés pour la gestion par le propriétaire. Activer la variable uniquement sur les installations où cette publication est attendue. Le propriétaire choisit le site parent HTTPS et la durée depuis les options du tableau. La validation TLS et de cadrage reste nécessaire sur le proxy de déploiement.

Préserver les en-têtes de `/embed/live/` et de `/api/embeds/live/`, dont `Content-Security-Policy`, `Cache-Control`, `ETag` et `X-MonApp-View-Lease-Ms`. Retirer `Authorization` des journaux. Le navigateur conserve le jeton en mémoire après avoir effacé le fragment de l’adresse. Le jeton autorise une lecture directe de la projection et le navigateur applique séparément la restriction d’origine parente.

La projection limite l’inspection à 2 000 objets et 4 Mio, avec un maximum de 128 Kio par objet inspecté et 2 Mio pour le résultat. Si le tableau dépasse les limites de projection, la lecture est refusée jusqu’à rechargement sur un tableau compatible. Le navigateur relit toutes les quatre secondes et retire la scène en huit secondes au maximum après la dernière autorisation.

Désactiver `MONAPP_LIVE_BOARD_EMBEDS` ou revenir à un paquet antérieur ferme les routes en direct. Les versions figées ont leur propre option. Réactiver le direct permet de retrouver les publications encore valides. Retirer les publications concernées avant la bascule si elles doivent rester inaccessibles lors d’une réactivation.

Servir `/sw.js`, `/offline.html`, `/manifest.webmanifest` et les icônes depuis le même paquet que le site. Laisser le navigateur revalider le service worker et le manifeste quand le paquet change. Les ressources avec empreinte dans `/assets` conservent leur cache public immuable. [Recette d’installation et de coupure](../../.local/recette-application-installable-focus.log)

Avant un retour à un paquet antérieur aux copies de cadres de groupe, laisser les onglets synchroniser leurs actions groupées. Les brouillons chiffrés de création et de suppression groupées utilisent les messages `op-batch-create` et `op-batch-delete` et demandent un paquet compatible pour être rejoués. Les copies déjà confirmées utilisent le stockage d’objets du tableau. [Rejeu des copies](../quality/product-recipe.md#copies-du-contenu-dun-cadre-pour-les-groupes)

## Contribution visiteur par lien

Sur un projet de recette, ajouter `MONAPP_VISITOR_CONTRIBUTION=1` à la configuration HTTPS des liens visiteurs. Dans le modèle OpenShift, les deux paramètres valent `1` par défaut ; `-p MONAPP_VISITOR_CONTRIBUTION=0` limite les liens à la lecture. Le rendu géré des appels de groupe refuse la contribution lorsque les liens visiteurs sont désactivés.

Dans **Partager**, le propriétaire choisit **Peut modifier** pour **Toute autre personne avec le lien** : le lien est créé aussitôt. Passer ensuite de **Peut voir** à **Peut modifier**, ou l’inverse, garde la même adresse et vaut tout de suite, sans sortir les visiteurs présents : toute personne qui a reçu le lien change de droit. Seul **Aucun accès** ou un nouveau lien rend l’adresse inutilisable. Une image antérieure refuse un lien dont le droit a changé ; il rouvre au retour de l’image à jour. Les visiteurs travaillent alors dans la même coquille que les membres : ils créent, modifient, déplacent, copient et suppriment des post-it, textes, formes, connecteurs, dessins, images, tableaux, zones et cartes mentales. Restent fermés les objets verrouillés, les copies liées, les fichiers joints, les maquettes et les cartes dépendantes. Un texte qui contient un lien garde ses mots ; seul son style change et l’adresse n’est montrée qu’aux membres. Les étiquettes, la bordure et le format d’un post-it déjà posé attendent l’option V13. Chaque visiteur annule et rétablit ses propres gestes. Les membres voient chaque action confirmée sous un pseudonyme dans l’historique. Les écritures sont suspendues pendant une manche privée. Un tableau accepte les ajouts des visiteurs jusqu’à 14 Mio de lecture, mises en forme comprises, ou 9 000 objets, et un lien enregistre au plus 256 Mio ; au-delà, le visiteur lit pourquoi. Un nouveau lien règle la limite du lien ; un tableau plein le reste tant que son contenu n’est pas allégé. Les outils que l’animation retire aux participants disparaissent aussi chez les visiteurs. **Avant de garder ou d’activer la contribution avec cette version, retirer les liens de contribution ouverts auparavant** : ils reçoivent eux aussi le droit de modifier et de supprimer tout objet ouvert, plus large que celui annoncé à leur création. En recette, vérifier dans un navigateur sans compte la convergence avec un membre, la reprise après redémarrage du Pod et le retrait des accès par le propriétaire. La recette OpenShift partagée reste à réaliser. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md) · [Fiche du lot visiteur](../../specs/018-experience-mural/lots/11-visiteur.md)

Dans **Partager**, **Réglages avancés**, **Capacité du lien**, le propriétaire choisit 50 ou 120 visiteurs à la création. Les liens ordinaires démarrent à 50. Une place est liée à la session jusqu’à son expiration ou jusqu’à **Fermer la visite**. Un lien plein répond `visitor_session_limit`. Un refus de cadence utilise ses propres codes. Pour un lien protégé, répartir l’admission sur des vagues qui respectent 20 vérifications par adresse et 60 par lien chaque minute, avec deux dérivations simultanées par processus. Valider les adresses observées derrière la Route avant les mesures. [Recette grand atelier](../../specs/015-contribution-visiteur/quickstart.md#t011b--ouvrir-un-atelier-de-120-invités)

Le binaire précédent garde les sessions déjà admises et limite les nouvelles à 50 par lien. Un retour ultérieur au candidat restaure le choix de 120 pour un lien encore valable. Pour fermer les visites pendant un retour, retirer le lien avant de remplacer l’image, puis sauvegarder cet état et vérifier le refus de l’ancien lien. Rouvrir le dialogue **Partager** pendant un changement de version pour relire les options du serveur courant.

Sur un tableau d’organisation, ouvrir **Liens visiteurs de l’organisation** depuis la gestion de l’organisation. Le propriétaire de l’organisation choisit **Lecture seule** ou **Lecture et contribution** pour les classifications publiées sélectionnées. Un mode **Fermé**, un SSO obligatoire ou un niveau restrictif ferme le partage. Pour retirer tous les liens d’une organisation, enregistrer le mode **Fermé**. Le changement révoque les liens en cours et conserve les contributions confirmées. [Contrat de politique](../../specs/015-contribution-visiteur/contracts/contribution.md#politique-dorganisation)

Tous les visiteurs, en lecture seule compris, reçoivent les changements simples de texte et de géométrie sur la connexion WebSocket ouverte. En recette, vérifier une ouverture sans compte, une mise à jour dans chaque sens, le retrait du lien et une nouvelle lecture complète après reconnexion ou changement d’apparence. Déplacer ou redimensionner, comme le texte simple d’un membre, ne doit pas déclencher de lecture complète ; le texte d’un visiteur, créer, supprimer, mettre en forme ou changer un connecteur en déclenche une par page, environ une par seconde au plus. Si le serveur renvoie `429`, le navigateur respecte `Retry-After` ou attend la fenêtre de 60 secondes en son absence. Une instance accepte au plus 512 liaisons de visiteurs, dont 384 en lecture seule ; au-delà, la page relit le tableau toutes les dix secondes. Les pages ouvertes avant cette version gardent leur parcours de lecture. Quand la contribution est désactivée sur l’instance, les liens en lecture seule relisent aussi le tableau toutes les dix secondes. Le système vérifie de nouveau le droit et l’état du tableau au moment du rattrapage. Une attestation est propre à une connexion. Le retour à l’ancien binaire conserve les écritures confirmées sur le même volume SQLite. [Scénarios et résultats](https://github.com/jpfroud/monapp/blob/70040ccd/docs/plans/current.md#priorité-du-4-décembre--partage-sans-compte)

Avec un lien **Peut modifier**, visiteurs et membres se voient : nom affiché, curseur, vue de la personne suivie. Un lien **Peut voir** ne montre personne et n’apprend rien des présents. En recette, ouvrir une visite de chaque sorte à côté d’un membre, suivre dans les deux sens, démarrer une manche privée puis retirer le lien : les curseurs se cachent pendant la manche, la personne disparaît au retrait. Rien de tout cela n’est enregistré ; un redémarrage du serveur donne de nouveaux identifiants.

Dans un navigateur contributeur sans compte, ouvrir un post-it au double-clic puis mettre en forme une sélection. Quand un texte contient un lien, le serveur refuse sa réécriture, conserve le lien et retire sa destination de tout ce que la page reçoit. Vérifier avec un membre qui a le droit de voir cette destination. Si la confirmation est perdue, un réessai de la même commande renvoie le reçu existant. Les formats du nouveau journal sont écartés par le binaire précédent pendant un retour de version. La sauvegarde restaurée conserve la scène et les liens. [Recette de retour](../../.local/RECU-f6a99ee.json)

Dans un navigateur contributeur compatible, l’outil **Texte** place une zone de texte. Vérifier la saisie, le déplacement et la mise en forme depuis un second navigateur membre, puis le rechargement. Au retour d’un binaire qui gère le texte libre vers `f6a99ee`, les zones confirmées restent visibles. Le binaire précédent écarte les actions de texte libre de la visite. Tester le volume sauvegardé avec une création annulée en attente de rétablissement. Une nouvelle écriture de post-it sur ce volume recrée un historique que le candidat peut reprendre. [Recette de retour](../../specs/015-contribution-visiteur/quickstart.md)

Le contrôle de **Formes** couvre un rectangle et une ellipse, leur déplacement et le redimensionnement par les coins. Après redémarrage, la même session retrouve les reçus confirmés. Un retour à `a4ec6c0` conserve les formes enregistrées et écarte le rétablissement d’une création annulée. Après restauration sur le candidat, ce rétablissement crée une nouvelle incarnation. Vérifier le refus après retrait du lien et l’état inchangé du tableau. [Recette](../../.local/RECU-a05a20b.json)

Pour ouvrir la discussion aux invités, le propriétaire choisit **Peut modifier** pour **Toute autre personne avec le lien**, puis coche **Autoriser les commentaires visiteurs** sous **Réglages avancés**. Vérifier **Commenter la note** sur un post-it depuis un contexte sans compte, puis **Commentaires des invités** dans le menu membre. Choisir **Aucun accès** et vérifier la fermeture de l’accès de l’invité ainsi que la conservation du message côté membre. Tester le retour de version puis la restauration sur un volume synthétique avec un fil confirmé et un lien révoqué. La version antérieure à cette option ignore les données du fil. Le candidat les retrouve au redémarrage sur le même volume. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md#t008c3e--commenter-un-post-it-pendant-une-visite)

En contribution, vérifier l’outil **Formes et connecteurs** depuis un contexte invité, puis le rendu côté membre et dans une lecture seule. Déplacer une extrémité et confirmer que la flèche suit. Après un redémarrage, vérifier le reçu depuis la même visite. Tester la révocation et le retour de version sur une base synthétique qui contient une liaison publiée et une autre annulée. La liaison publiée reste visible sur l’ancien binaire et les actions réservées à l’historique v9 y sont refusées. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md#t008c3f--relier-deux-objets-pendant-une-visite)

Pour qualifier l’apparence, sélectionner un connecteur autorisé en tant que contributeur. Modifier le libellé et le trait, puis vérifier le rendu chez un membre, un autre invité et un lecteur. Annuler une modification qui avait donné une valeur explicite à un champ initialement absent. Après redémarrage, vérifier le reçu depuis la même visite. Au retour à la version v9, les styles confirmés sont visibles et le rejeu de leurs commandes est refusé. La restauration v10 revalide les générations avant un rejeu. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md#t008c3g--modifier-un-connecteur-pendant-une-visite)

Le visiteur contributeur peut retirer un post-it autonome. La récupération native garde la note et son format jusqu’à 30 minutes selon les budgets applicables. Un membre éditeur peut retrouver la suppression dans le journal après avoir fermé le lien. Vérifier la révision, le contenu et la génération restaurée sur la sauvegarde, puis le refus d’une récupération expirée. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md#t008c3h--supprimer-un-post-it-pendant-une-visite)

Les quatre réglages d’apparence V13 disposent de leur propre commutateur `MONAPP_VISITOR_HISTORY_V13_STYLES`, à 0 par défaut pendant la transition. Une suspension de ce commutateur préserve la contribution visiteur, la consultation des styles confirmés, les reçus, l’annulation et le rétablissement. Seule la pose initiale des quatre champs est suspendue. La [procédure V13 consolidée](rolling.md#transition-v13-consolidée-de-lapparence-des-post-it-visiteurs) décrit la qualification et le retour vers le même paquet.

Avant un retour d’image, sauvegarder la base et retirer les liens contributeurs à fermer durablement depuis le candidat qui les gère. Vérifier qu’une session visiteur ouverte perd son accès et que les post-it confirmés sont toujours présents. Régénérer le modèle avec `MONAPP_VISITOR_CONTRIBUTION=0` pour suspendre cette fonction. Une suspension conserve les liens contributeurs encore valides. Une réactivation peut rouvrir leur accès, d’où le retrait préalable des liens concernés. [Contrat de contribution](../../specs/015-contribution-visiteur/contracts/contribution.md)

## Accès général par le lien du tableau

Dans **Partager**, sous **Accès par le lien**, le propriétaire choisit qui entre avec son compte et la simple adresse du tableau : **Restreint** (d’office), **Membres de** l’espace de travail, ou **Toute personne ayant un compte**. Ce dernier niveau est éteint par défaut. `MONAPP_GENERAL_ACCESS_ACCOUNTS=1` sur le conteneur l’allume pour les tableaux personnels seulement ; le modèle OpenShift n’expose pas ce réglage. L’inscription étant libre et l’adresse non vérifiée, l’allumer permet d’ouvrir un tableau à quiconque reçoit son lien : décision du propriétaire de l’installation.

Éteindre le réglage ferme aussitôt l’entrée, sans retirer les personnes déjà entrées ni effacer le choix : le rallumer rouvre les tableaux concernés. Pour une fermeture durable, repasser chaque tableau à « Restreint ». Archiver, déplacer ou céder un tableau le remet à « Restreint ».

Le choix occupe une ligne réservée de `board_invites`, jeton `general:members:` ou `general:accounts:` suivi du tableau, sans nouvelle table. La version précédente ne reconnaît pas ce jeton : après un retour d’image, personne n’entre par ce lien. Une remontée de version rouvre l’entrée sans geste : repasser les tableaux à « Restreint » avant le retour si elle doit rester fermée. La ligne compte alors parmi les invitations actives et disparaît avec « Annuler les invitations en attente ». Le journal d’une organisation inscrit `board.general_access.changed` et `board.general_access.joined`.

## Sauvegarde et restauration

Cette section vaut pour SQLite, la base par défaut. Avec PostgreSQL : [installer, sauvegarder, restaurer, reprendre une base](postgresql.md).

```powershell
pnpm backup --db .local/monapp.sqlite --out .local/backups/monapp-reprise.sqlite
```

La sauvegarde utilise l’API de copie SQLite et exécute `PRAGMA quick_check`. Elle publie un seul fichier après vérification et refuse une destination existante. Sur Windows, le volume peut imposer un déplacement sans écrasement à la place du lien physique. Tester une restauration en démarrant une instance isolée avec `MONAPP_DB` pointant vers une copie de la sauvegarde et en vérifiant les tableaux et les droits. Pour un basculement réel, arrêter l’instance active, préserver l’ancienne base et ses fichiers WAL associés, démarrer sur la copie approuvée et comparer l’état avant de rouvrir l’accès. La rétention et les objectifs de reprise dépendent du propriétaire du service.

Le contrôle local sur `D:` a utilisé un proxy TLS de boucle locale et une autorité de test fournie uniquement au client de recette. Il a vérifié les cookies sécurisés, les invitations, les refus interorigines, la convergence de deux éditeurs et la restauration des droits. Une installation partagée doit aussi qualifier le certificat et son renouvellement, la configuration réseau, l’accès à la base et la restauration hors machine. [Rapport](../../.local/recette-tls-locale.json)

La recette de livraison sur deux versions a installé leurs dépendances de production hors du dépôt et lancé chaque version dans son propre processus. Le proxy TLS a gardé la même adresse pendant les bascules. Après sauvegarde et arrêt des écritures, le retour à la première version a conservé les révisions confirmées jusqu’à la révision 3 et a permis une nouvelle écriture en révision 4. Les deux sauvegardes sont restées intègres et inchangées. Les temps mesurés concernent la boucle locale. [Livraison et retour arrière](../../.local/preuve-livraison-c2ca66cb/qualification.md)

Qualifier le paquet de secours avec les formats susceptibles d’être écrits dans la base et dans les brouillons locaux. Un paquet antérieur aux blocs de code garde leurs lignes en base, mais la recette isolée a observé le refus de leur import, l’absence de recherche et l’absence de garde de concurrence. Dès qu’un format nouveau est utilisé, assurer la reprise par une version qui le comprend et rejouer son parcours complet. Une restauration à une sauvegarde antérieure impose d’identifier les révisions postérieures et de valider leur récupération avant la réouverture du service.

### Retour avec des contrôles de prototype

Sur des copies synthétiques, le retour de `d94b3b0` à `1c84572` conserve les définitions de case dans le tableau et les copies de version. L’ancienne image accepte les modifications ordinaires. Elle refuse l’import ou le collage enrichi ainsi que le rétablissement d’une case supprimée. Après un tel refus, reprendre sur une image qui reconnaît la définition pour rétablir la case. Garder la sauvegarde et le reçu du test avec les deux digests utilisés. [Retour sur volume](../../.local/recette-prototype-controles/retour-volume.json) · [Import et collage](../../.local/recette-prototype-controles/retour-format-navigateur.json)

### Retour avec des post-it de plus de 8 étiquettes

Un paquet qui précède les couleurs d’étiquettes accepte 8 étiquettes par post-it au lieu de 20. Avant d’y revenir, chercher ces post-it sur une copie en lecture seule, dans les tableaux puis dans les zones publiées, qui gardent leur propre copie :

```sql
SELECT board_id, COUNT(*) AS post_it FROM board_objects
WHERE deleted = 0 AND json_array_length(payload, '$.tags') > 8 GROUP BY board_id;

SELECT e.board_id, e.version_id, s.frame_id FROM board_version_embeds e
JOIN board_version_embed_scopes s ON s.embed_id = e.id
JOIN board_versions v ON v.id = e.version_id AND v.board_id = e.board_id
WHERE e.retired_at IS NULL AND e.expires_at > unixepoch() * 1000 AND EXISTS (
  SELECT 1 FROM json_each(v.snapshot) o WHERE json_array_length(o.value, '$.tags') > 8);
```

Sans résultat aux deux, rien à faire : l’ancien paquet ignore les couleurs et les laisse intactes. Une zone publiée trouvée par la seconde requête peut devenir indisponible sous l’ancien paquet, même si le tableau a changé depuis : publier d’abord une version où ces post-it ont 8 étiquettes au plus, ou accepter l’interruption, limitée à 7 jours par l’expiration du lien.

Pour les tableaux trouvés par la première, réduire d’abord ces étiquettes avec le paquet courant, ou prévenir les propriétaires de ces tableaux de **ne pas supprimer ces post-it**. L’ancien paquet accepte la suppression, mais ni l’annulation ni « Récupérer » ne rendent le post-it, et sa copie de récupération expire après 30 minutes ; il faut alors une version du tableau ou la sauvegarde. Il refuse aussi, sans rien effacer, de changer les étiquettes de ces post-it, de les dupliquer, d’importer l’archive de leur tableau et de montrer une zone publiée qui les contient. La remise à niveau rétablit ces fonctions et les couleurs.

## Précontrôle du paquet de retour

Arrêter les écrivains et conserver une sauvegarde vérifiée avant la bascule. Le registre opérateur est un objet JSON dont chaque clé est le SHA‑256 exact du manifeste `.local/build-record/sha256.txt` du paquet approuvé. Le registre réside hors du paquet et son écriture est réservée à l’exploitation.

- `pre-sso` autorise le retour tant que la base ne porte aucune politique SSO active.
- `organization-sso-registry-v1` accepte une base sans registre ou un registre v1 valide, y compris avec une politique active. Inscrire ce contrat après recette du paquet exact avec le fournisseur OIDC prévu, une base protégée représentative et des accès refusés sans preuve. Conserver cette preuve avec l’empreinte approuvée. Pour un conteneur, rattacher aussi la preuve au digest de l’image qualifiée.
- Le champ `facilitatorLock` du registre vaut `sqlite-v1` pour les verrous d’animation de notes. Le contrat `sqlite-v2` couvre aussi les textes et ellipses à la racine. Le contrat `sso` conserve ses conditions. Le manifeste doit contenir le module de verrouillage et le précontrôle. Enregistrer chaque capacité après une recette du paquet exact sur un verrou actif.

```text
node scripts/managed-release-preflight.mjs --release <paquet> --registry <registre> --db <base> --stopped-db-sha256 <empreinte-de-la-base>
```

Exécuter la commande depuis le paquet courant qualifié. Arrêter tous les écrivains du volume et garder cette exclusivité jusqu’au démarrage du paquet de retour. Calculer le SHA-256 du fichier exact à reprendre après arrêt, puis fournir cette empreinte. Sous Windows, utiliser `Get-FileHash -Algorithm SHA256 -LiteralPath <base>`. Sous Linux, utiliser `sha256sum -- <base>`. Si un fichier `-wal`, `-shm` ou `-journal` existe encore, le précontrôle bloque. Utiliser un arrêt propre ou une sauvegarde SQLite neuve et vérifiée qui intègre les transactions validées. Préserver la base et ses fichiers auxiliaires d’origine.

Le code 0 en mode `stopped-immutable` atteste les octets du paquet et de la base arrêtée, ainsi que l’état compatible avec le registre opérateur. Un paquet sans capacité de verrouillage exige un registre vide, archives comprises. Tout paquet v1 exige le schéma SQLite v1 ou une base antérieure à ce schéma. Avec le schéma v2, utiliser le préparateur avant de revenir à un paquet v1. Les autres contrôles de retour, dont celui de classification automatique lorsqu’il s’applique, restent requis. La recette couvre séparément l’installation des dépendances, l’admission du registre par le serveur et le retour effectif.

Le mode de diagnostic sans empreinte conserve la lecture SQLite des données validées dans le WAL. Il ne délivre pas d’attestation hors ligne. Le code 1 indique un `reason` à résoudre avant toute bascule. Conserver le rapport et les empreintes avec la preuve de l’arrêt des écrivains. [Contrôle d’un paquet durable](../../.local/recette-prevol-lancement-paquet-8dd4ae60.json)

### Précontrôle de capacité du volume

Avant de couper le service, relever en lecture seule la taille de la base, de son WAL et de ses autres fichiers auxiliaires, ainsi que l’espace libre effectivement disponible sur le système de fichiers de données avec le compte qui exécutera la reprise. Sur OpenShift, vérifier le montage `/var/lib/monapp` et consigner le projet, les identifiants du PVC et du PV et la capacité effective du système de fichiers. Sur Docker, relever la source et la destination du montage du conteneur. Dimensionner la marge selon la croissance et le pic WAL mesurés sur une base représentative, les copies de travail et les archives conservées. Préparer une sauvegarde indépendante du volume de reprise et en vérifier la restauration.

Après l’arrêt de tous les écrivains, vérifier l’exclusivité, le même volume et sa capacité montée, puis mesurer de nouveau l’espace libre et la taille du fichier SQLite fermé. Relever les fichiers auxiliaires et appliquer le contrôle immuable ci-dessus avant toute copie ou publication. Mesurer aussi la destination si elle se trouve sur un autre système de fichiers. Consigner les mesures datées et le seuil du workflow dans le dossier d’intervention.

Pour le retour v2 vers v1 avec publication sur le même volume et conservation d’une archive v2, prévoir un espace libre strictement supérieur à **deux fois la taille de la base SQLite arrêtée plus 32 Mio**. Ce seuil est propre au workflow qui crée une copie v1 préparée et une copie de sauvegarde v2 en plus du fichier original. Pour les autres workflows, dimensionner l’espace selon leurs copies, leurs fichiers temporaires et leurs destinations. L’archive v2 locale reste complémentaire à la sauvegarde indépendante.

Si la marge manque, suspendre la bascule. Sur OpenShift, suivre la procédure d’extension de la StorageClass et du pilote pour le même PVC, conserver les identifiants PVC/PV et répéter la mesure sur le système de fichiers effectivement agrandi. Reporter la nouvelle demande dans `DATA_SIZE` pour les prochaines générations du manifeste. [Paramètres OpenShift](../../openshift/README.md#génération-et-vérification)

### Retour du registre de verrous d’animation de v2 vers v1

Lever les verrous d’animation des textes et ellipses avec la version qui les a posés. Les verrous de notes peuvent rester actifs si le paquet de retour accepte le contrat v1. Arrêter les écrivains, conserver la base v2 et calculer son empreinte sur le fichier fermé. Utiliser un chemin de sortie neuf.

```text
node scripts/prepare-facilitator-lock-return.mjs --db <base-fermee> --out <copie-v1-neuve> --stopped-db-sha256 <empreinte-source>
```

Le préparateur vérifie le schéma source, les revendications et l’intégrité de la copie. Il publie la copie préparée avec son empreinte. Exécuter le précontrôle immuable sur cette copie avec le paquet de retour et le registre opérateur. Le précontrôle courant accepte les deux contrats dans le registre. Pour répéter le contrôle avec l’outil du paquet v1, utiliser un registre d’approbation compatible v1 validé par l’exploitation. Utiliser l’empreinte de sortie, conserver les deux fichiers et vérifier les révisions après démarrage. Sur OpenShift, garder le Deployment à zéro jusqu’à la préparation et au précontrôle du volume de reprise.

Sur un volume Linux, le préparateur crée la copie avec les droits `0600`. Avant la reprise, attribuer la copie au groupe de données du Pod et appliquer le mode `0660`. Vérifier que le compte de service peut lire et écrire le fichier et que le dossier autorise la création des fichiers auxiliaires. Réutiliser l’empreinte de sortie pour le contrôle final.

### Index de recherche au démarrage

Le premier démarrage sur une base remplie crée l’index SQLite `library_search_documents_first_by_board` avant l’écoute. Cet index est additif. Les documents FTS, leurs identifiants et la version de leur format restent en place. Les démarrages suivants réutilisent l’index existant.

Avant la mise à niveau, démarrer le paquet sur une copie sauvegardée représentative avec le volume et les ressources du déploiement. Mesurer le délai jusqu’à la première sonde réussie, la hausse de taille de la base et le pic du WAL pendant la création. Comparer ces valeurs à la marge du volume et au budget de démarrage. Mesurer aussi des insertions et suppressions de documents sur cette copie. L’index est entretenu lors de ces mutations.

Pour revenir au paquet précédent, appliquer les précontrôles habituels sur la base arrêtée. Ce paquet conserve sa requête de recherche et SQLite continue à maintenir l’index. Laisser l’index en place pendant le retour et vérifier la recherche et une nouvelle écriture avant de rouvrir le service.

## Connexion d’organisation OpenID Connect

Le [guide du SSO pour Docker et OpenShift](sso-installation.md) décrit le montage du secret, le raccordement au fournisseur et la vérification des droits. Le chemin absolu `MONAPP_OIDC_CLIENT_SECRET_FILE` peut remplacer `MONAPP_OIDC_CLIENT_SECRET`. Un seul mode de fourniture du secret est admis.

La connexion d’organisation s’active avec `MONAPP_SECURE_COOKIES=1`, `MONAPP_PUBLIC_ORIGIN`, `MONAPP_OIDC_ISSUER`, `MONAPP_OIDC_CLIENT_ID` et `MONAPP_OIDC_CLIENT_SECRET`. L’origine publique est une URL HTTPS limitée à l’origine, avec son port si nécessaire. Le fournisseur enregistre l’URL de retour exacte `<origine>/api/auth/oidc/callback`. L’émetteur configuré est son identifiant HTTPS, tel qu’il figure dans son document de découverte. Conserver le secret de client dans le coffre de l’installation. Le proxy préserve l’hôte public et masque la chaîne de requête de la route de retour dans ses journaux.

Le fournisseur doit annoncer PKCE `S256`, signer les jetons d’identité en `RS256`, accepter `client_secret_basic` et servir les points d’autorisation, de jeton et de clés sur l’origine HTTPS de l’émetteur. L’association exige une réauthentification du fournisseur avec `max_age=0` et un `auth_time` vérifiable. Le compte local confirme aussi son mot de passe. Les accès aux tableaux dépendent des rôles Canevif. Le fournisseur est configuré pour l’installation. Le parcours temporaire de cinq minutes se termine sur l’instance qui l’a ouvert. [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation) · [Découverte OIDC](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderConfigurationValidation) · [Sécurité OAuth](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1)

Pour désactiver la connexion OIDC facultative, retirer toutes les variables `MONAPP_OIDC_*`, puis redémarrer. Les comptes locaux conservent leur mode de connexion et leurs rôles. Les associations restent dans la base sauvegardée et peuvent servir à nouveau avec le même émetteur. Le cycle de vie des comptes et la révocation centralisée font partie de la qualification du fournisseur sur l’installation partagée.

### Démarrage avec une politique SSO obligatoire déjà préparée

Le serveur refuse par défaut une base qui contient une politique active. `MONAPP_ORGANIZATION_SSO_RUNTIME=1` ouvre uniquement une base existante avec un registre v1 valide et au moins une politique active. L’origine publique HTTPS canonique, l’émetteur exact et l’identifiant du client OIDC doivent correspondre à chaque politique active. Chaque organisation concernée doit avoir un seul propriétaire courant, avec un compte actif et une association OIDC valide pour cet émetteur ; sinon elle reste fermée, voir ci-dessous. Une session fraîche du propriétaire est requise pour accéder aux données protégées. Son expiration n’empêche pas le redémarrage et impose une nouvelle vérification à l’ouverture du tableau.

Préparer un registre et ses associations sur une copie sauvegardée, hors ligne, avec tous les processus et accès d’écriture arrêtés. Sur OpenShift, attendre la fin du dernier Pod après mise à zéro du Deployment et conserver une seule instance à la reprise. Le registre est fixe pendant l’exploitation de cette version. Maintenir le volume inaccessible aux autres écrivains. Le bilan d’administration reste en mode aperçu. La préparation crée un fichier candidat indépendant. Le script est livré dans les sources et dans l’image Linux.

Avant la bascule, vérifier sur le paquet et la copie cibles que le propriétaire peut réellement obtenir une preuve fraîche auprès du fournisseur. Vérifier également le refus d’un accès protégé par mot de passe seul, la reprise après expiration et la santé du proxy. Le contrôle de démarrage vérifie les associations en base et le profil déclaré. La sonde de santé n’effectue pas d’échange OIDC. Tester l’accès TLS au fournisseur et au retour public, le secret, le sujet du compte ou le `sub` pairwise et la configuration du client. Laisser le secret dans le coffre et exclure les paramètres de retour OIDC des journaux. Avant une première mise en service, qualifier les limites d’expiration WebSocket et l’effacement des données locales avec les configurations retenues. Les contenus déjà récupérés par un poste avant le basculement restent soumis à sa politique de conservation.

En cas d’erreur de démarrage, `organization_sso_active_registry_required` indique l’absence d’un registre actif, `organization_sso_runtime_config_invalid` une configuration SSO insuffisante ou invalide, `organization_sso_runtime_profile_mismatch` un profil différent et `organization_sso_runtime_owner_unavailable` des tables de propriétaires ou d’identités illisibles. Une origine ou une configuration OIDC incomplète peut également produire un diagnostic de configuration avant ces contrôles. Le rapport de compatibilité du paquet et le démarrage doivent réussir sur la copie avant toute réouverture des écritures. Le scellé T212 précédant ce mode refuse une base active même si son précontrôle sait lire le registre v1. Le contrôle opérateur doit empêcher tout paquet antérieur incompatible d’accéder au volume actif. Utiliser un paquet de retour déjà qualifié pour la même politique ou la sauvegarde précédant la politique sous le contrôle de l’exploitation. Supprimer une ligne de politique peut rétablir les conditions d’un ancien jeton. Garder les marqueurs et la preuve de retour arrêtée avec le paquet.

#### Un espace fermé au démarrage

Un propriétaire suspendu par l’annuaire n’arrête pas l’installation. Le serveur démarre, sert les autres espaces et garde le sien fermé à tous ses membres, administrateurs compris, même avec une preuve d’identité fraîche. Il écrit une ligne par espace fermé dans son journal d’erreurs, avec l’identifiant de l’espace et jamais son nom :

| Code | Cause | Pour rouvrir |
|---|---|---|
| `organization_sso_owner_suspended` | L’annuaire a suspendu le propriétaire | Le réactiver dans l’annuaire. S’il est parti pour de bon, [confier l’espace à un membre](administration-avancee.md#remplacer-un-propriétaire-parti-pour-de-bon) |
| `organization_sso_owner_unlinked` | Son compte n’a pas d’association avec l’émetteur | Rétablir l’association sur une copie, puis la qualifier |
| `organization_sso_owner_missing` | L’espace n’a pas de propriétaire | Restaurer une sauvegarde saine |

L’espace rouvre sans redémarrage dès que la cause a disparu. Surveiller ces codes après chaque relance : la sonde de santé reste verte. Une suspension prononcée pendant que le serveur tourne ne ferme pas l’espace tout de suite ; elle le ferme à la relance suivante. Une image antérieure à cette règle refuse encore de démarrer dans ce cas.

### Préparer le registre sur une nouvelle copie hors ligne

Exécuter le script avec Node 24 depuis l’image ou les sources qualifiées de la version cible. Avec les sources, installer les dépendances verrouillées avant la préparation. Prendre un instantané détaché après l’arrêt des écrivains. La commande accepte une sauvegarde produite par `scripts/backup.mjs`, ou un instantané arrêté constitué du fichier SQLite et de son WAL s’il existe. Garder les deux fichiers ensemble. Un journal de retour SQLite résiduel demande une récupération préalable sur une copie de travail. Utiliser un répertoire de destination privé sur un volume local, avec assez d’espace pour la copie de travail et le résultat. Appliquer les ACL du répertoire avant de traiter une sauvegarde sous Windows.

```text
node scripts/prepare-organization-sso.mjs --source <instantane.sqlite> --out <candidat-neuf.sqlite> --organization <id-organisation> --owner <id-proprietaire> --max-auth-age-seconds <secondes> --expected-version <version>
```

Utiliser le profil et les variables OIDC du démarrage décrit ci-dessus. L’opérateur indique les identifiants exacts et la version de politique attendue. La version zéro désigne une politique absente. Une politique désactivée exige sa version courante. Une politique déjà active est refusée. L’âge maximal accepté va de 1 à 604 800 secondes. La préparation fixe le seuil d’authentification à la seconde de la transaction. Prévoir une nouvelle vérification du propriétaire dans la recette du candidat.

La commande ouvre SQLite sur une copie de travail. Elle vérifie les empreintes des fichiers sources au début et avant la publication, utilise le Backup API SQLite pour inclure les transactions WAL validées et vérifie l’intégrité, les clés étrangères et l’admission du registre avant de publier le résultat. L’index partagé `-shm` est reconstruit dans l’espace privé. La détection d’un changement observé ne suffit pas à vérifier l’arrêt des écrivains. Les fichiers sources doivent être ordinaires et dépourvus de liens multiples. Le résultat tient dans un fichier neuf et la commande refuse une destination existante, y compris un fichier compagnon.

Conserver l’instantané de départ pour le retour et qualifier le démarrage du candidat, l’accès effectif chez le fournisseur et le refus par mot de passe seul sur une installation isolée. L’outil vérifie le profil déclaré et le propriétaire courant. Il ne contacte pas le fournisseur et ne démarre pas le serveur. Le résultat JSON contient les états du contrôle sans les identifiants ni le secret OIDC. Après une interruption ou un résultat `workspaceRemoved: false`, contrôler dans le répertoire de destination l’espace privé portant le préfixe `.monapp-sso-prepare-`. Ce dossier peut contenir des copies sensibles. [SQLite WAL](https://www.sqlite.org/wal.html#the_wal_file) · [SQLite Backup API](https://www.sqlite.org/backup.html)


### Recette HTTPS locale

La recette HTTPS locale peut être répétée sur Windows avec un certificat éphémère. La confiance Node est limitée au processus de test. Le navigateur utilise un contexte isolé, avec les deux origines maintenues sur la boucle locale.

```powershell
$fixtureCertificates = Join-Path ([IO.Path]::GetTempPath()) ('monapp-oidc-' + (New-Guid).ToString('N'))
pwsh -NoProfile -NonInteractive -File tests/support/new-oidc-test-cert.ps1 -Directory $fixtureCertificates
$env:MONAPP_OIDC_BROWSER_CERTS = $fixtureCertificates
$env:NODE_EXTRA_CA_CERTS = Join-Path $fixtureCertificates 'ca.pem'
$env:MONAPP_ALL_BROWSERS = '1'
pnpm build
pnpm test:e2e tests/browser/identity-tls.spec.mjs
```

## Annuaire de comptes SCIM Users

L’interface d’annuaire est désactivée par défaut. L’activer derrière l’origine HTTPS canonique avec `MONAPP_SECURE_COOKIES=1`, `MONAPP_SCIM_DIRECTORY_ID` et l’identifiant d’une organisation existante dans `MONAPP_SCIM_ORGANIZATION_ID`. L’identifiant d’annuaire est un UUID stable pendant les rotations. L’adresse de base est `<origine>/scim/v2`.

Générer un jeton aléatoire de 32 octets encodé en base64url et le conserver dans le coffre de l’annuaire. Configurer `MONAPP_SCIM_TOKEN_SHA256` avec l’empreinte SHA-256 hexadécimale de la chaîne présentée et `MONAPP_SCIM_TOKEN_EXPIRES_AT` avec son échéance RFC 3339 en UTC. Le client envoie la chaîne dans `Authorization: Bearer`. Le serveur refuse un jeton expiré. Pour une rotation, remplacer l’empreinte et l’expiration et redémarrer avec le même identifiant d’annuaire.

L’annuaire crée des comptes dédiés avec le rôle de membre. Une adresse déjà utilisée entraîne un refus. Pour autoriser leur connexion, configurer l’émetteur et le client OIDC décrits ci-dessus, puis `MONAPP_SCIM_BIND_OIDC_SUBJECT=1`. Dans ce mode, la création associe l’`externalId` exact au `sub` du jeton vérifié pour cet émetteur. Qualifier cette correspondance sur le fournisseur retenu et sur un compte de test avant tout import réel. L’annuaire prend en charge la découverte, la création, la lecture et la mise à jour du nom affiché et de l’état `active` des utilisateurs. [Schéma SCIM](https://www.rfc-editor.org/rfc/rfc7643.html) · [Protocole SCIM](https://www.rfc-editor.org/rfc/rfc7644.html)

Le nombre de comptes n’a pas de plafond ; celui d’un espace reste de 200 membres. Par défaut, chaque compte créé entre dans l’espace de `MONAPP_SCIM_ORGANIZATION_ID` tant qu’il y reste une place, puis les suivants sont créés sans espace. Au-delà de 200 comptes, régler `MONAPP_SCIM_ENROLL_MEMBERS=0` avant le premier import : aucun compte n’entre alors d’office, et l’espace garde ses places pour les personnes invitées. Un compte sans espace se connecte, crée ses tableaux et reçoit ceux qu’on partage avec lui. Il entre dans un espace par l’invitation habituelle ; les accès de ses groupes s’appliquent à ce moment-là, pas avant. Un paquet antérieur ignore ce réglage et refuse de nouveau les comptes au-delà de 200.

**Comptes nés avant l’import.** Une personne déjà connectée en SSO possède un compte que l’annuaire ne crée pas une seconde fois : il répond 409 et ne peut donc pas la suspendre. Avec `MONAPP_SCIM_BIND_OIDC_SUBJECT=1`, l’exploitant décide du rattachement, sur le serveur et avec la configuration de l’installation :

```bash
node server/manage-accounts.mjs directory                            # liste, sans rien changer
node server/manage-accounts.mjs directory --attach-all               # tous, sauf ceux qui gardent un mot de passe local
node server/manage-accounts.mjs directory --attach <identifiant>     # un compte désigné, option répétable
```

Le compte est reconnu par l’identité qu’un jeton SSO vérifié lui a liée, jamais par son adresse. Sauvegarder la base et lire la liste d’abord. Le rattachement ne donne aucun droit et ne fait entrer dans aucun espace. Le nom et l’état du compte dépendent ensuite de l’annuaire, son mot de passe local ne sert plus, et aucune commande ne le détache. **Ne pas rattacher le compte de secours** ; un compte marqué « propriétaire d’un espace » reste hors de `--attach-all` et se désigne un par un : si l’annuaire le suspend, l’espace n’a plus de propriétaire actif, et l’installation refuse de redémarrer si le SSO y est obligatoire. Le journal d’annuaire inscrit un rattachement comme une création de compte : noter la date de la commande. L’annuaire retrouve ces comptes par `externalId`, égal au `sub` du fournisseur ; relancer ensuite sa synchronisation. Un compte à mot de passe jamais lié au SSO n’apparaît pas dans la liste : la personne associe d’abord son identité, ou l’exploitant remplace son mot de passe sans le transmettre, ce qui ferme l’accès.

La suspension ferme les sessions et les liens visiteurs émis par le compte. Elle invalide les modifications mises en file. Les tableaux et leurs propriétaires restent conservés. La réactivation permet une nouvelle connexion et crée de nouveaux périmètres d’écriture. Le journal SQLite d’annuaire conserve les 10 000 derniers événements d’identité de service par annuaire. La base refuse une insertion de session pour un compte suspendu. Le paquet de secours doit comprendre la suspension et le cycle des brouillons. Retirer la configuration d’annuaire désactive son API tout en conservant les comptes gérés et leur état.

**Ce que gardent les journaux.** Le journal d’un espace garde sept réserves de 10 000 actions : cessions de l’espace, retraits de membres, nominations et désactivations, autres gestes d’administration, partage des tableaux, classification des tableaux, contenus. Répéter une action ne chasse donc que celles de sa réserve. Le journal de l’annuaire garde 10 000 suspensions et réactivations d’un côté, 10 000 créations et changements de nom de l’autre ; celui des groupes sépare de même créations et suppressions des mises à jour. L’effacement va par paquets de 100. La lecture par programme (`/audit/changes`) répond 409 `audit_checkpoint_changed` dès qu’une réserve a perdu une action depuis le repère : reprendre alors un export CSV et une nouvelle fenêtre. **Retour arrière** : un paquet antérieur ramène chaque journal à 10 000 actions, toutes réserves confondues, à sa première écriture. Exporter le CSV avant.

La même configuration active les groupes directs. `/scim/v2/Groups` accepte jusqu’à 2 000 groupes et 2 000 membres par groupe, avec un corps de 512 Kio au plus. Une page de groupes qui contient leurs membres en rend dix au plus ; suivre `startIndex`. Un groupe « Tout le personnel » qui dépasse ce plafond est refusé : ne pas l’envoyer, les comptes n’en dépendent pas. La recherche d’égalité porte sur `displayName` ou `externalId`. Les réponses peuvent exclure `members`. Le propriétaire retrouve les noms, effectifs et dates depuis **Groupes d’annuaire** dans son espace de travail.

Un propriétaire de tableau qui possède aussi son organisation peut attribuer un rôle à un groupe de l’annuaire actif. Un tableau accepte 20 groupes et un groupe peut être associé à 16 tableaux. Les effectifs affichés portent sur l’annuaire. L’accès effectif est réservé aux membres actuels de l’organisation. Désactiver ou remplacer l’annuaire conserve les attributions existantes. Pour les retirer, le propriétaire du tableau ouvre **Accès par groupe** et confirme chaque retrait. Un changement SCIM projette les rôles et la validité des brouillons dans la transaction.

Dès la première attribution par groupe, choisir pour le retour arrière un paquet qui sait la recalculer lors d’une mutation SCIM. Le précontrôle d’un paquet antérieur exige que `board_group_grants` soit vide après le retrait des attributions par l’interface et la vérification des accès résultants. Une autre voie consiste à restaurer une sauvegarde qui précède l’activation, en comptant les écritures à reprendre depuis ce point. Garder une sauvegarde des octets actuels avant de remplacer une instance.

Le propriétaire de l’organisation peut attribuer jusqu’à 20 groupes à un espace privé, sous **Accès à l’espace par groupe**. Avant de revenir à un paquet qui comprend les groupes de tableau mais précède ceux d’espace, retirer les attributions d’espace avec le paquet actuel. Vérifier les accès effectifs sur les tableaux concernés et contrôler que `SELECT count(*) FROM space_group_grants` donne zéro avant de démarrer le paquet antérieur. Le banc sur une base isolée a conservé une modification acquittée, les droits directs et les droits par groupe de tableau après le retrait. [Retour arrière des groupes d’espace](../../.local/recette-retour-droits-espace-be2e70bc.json)

## IA

Absente sans réglage. Branchement, vérification, limites et coupure : [Brancher une IA](ia-installation.md). En cas de panne, lancer `node server/ai/check.mjs` dans le conteneur ; les tableaux ne dépendent pas de l’IA.

## Classification des tableaux

Le propriétaire d’organisation prépare et publie le catalogue depuis **Classification des tableaux**. Après activation, choisir un paquet de secours compatible avec les versions du catalogue, les niveaux des tableaux et l’export d’audit étendu. Un paquet précédent peut ouvrir les tableaux sans afficher les niveaux et créer des tableaux sans leur appliquer le défaut. La recette de reprise vérifie la publication, les droits des membres, le statut non publié d’un brouillon et le CSV avec les motifs avant de rouvrir les écritures. Le paramètre `details=classification` active les cinq colonnes supplémentaires de l’export.

Après le premier réglage propre à un espace, le paquet de secours doit comprendre `space_classification_defaults`. Si un paquet plus ancien a retiré un niveau encore choisi comme défaut d’espace, le paquet courant refuse la création dans cet espace tant que le réglage est orphelin. Le propriétaire choisit un niveau publié ou rétablit l’héritage depuis l’espace. Le changement est audité et autorise la reprise des créations et des publications.

Une fois une restriction de réplication publiée, utiliser un paquet de secours qui vérifie cette politique sur les lectures HTTP de fichiers. Un paquet antérieur ignore le réglage stocké et ses droits de téléchargement suivent le partage du tableau. Avant la réouverture des écritures, vérifier sur la version de secours le téléchargement par le propriétaire, le refus d’un autre membre et le transfert des droits lors d’un changement de propriétaire.

La planification se règle sous **Détection des informations**, puis **Analyses planifiées**. Une activation rend les tableaux actifs disponibles pour le premier passage. Après un résultat, le tableau redevient éligible après 45 minutes. Une modification des règles ou une publication du catalogue rouvre l’échéance. Une instance traite au plus une tâche de fond à la fois dans le budget commun de trois analyses. La base conserve le dernier résultat, son instantané et le bail de travail. Lors d’un arrêt, le worker se ferme et un bail inachevé devient réutilisable à son échéance. La désactivation et l’archivage retirent leurs travaux et résultats.

En cas de retard, contrôler sur une copie SQLite en lecture seule l’âge de l’échéance disponible la plus ancienne dans `board_discovery_jobs`, puis vérifier les erreurs de planification et la durée des analyses. Vérifier la capacité avant de promettre une cadence horaire pour plusieurs organisations. Lors d’un retour à un paquet qui précède la planification, désactiver d’abord cette fonction avec le paquet courant. Une réactivation après mise à niveau reconstruit les échéances à partir des tableaux actifs. Le niveau appliqué reste géré par la classification des tableaux.

Pour revenir à un paquet qui précède la classification automatique, arrêter les écrivains, conserver une sauvegarde vérifiée et lancer `node scripts/check-classification-rollback.mjs --db <base>` avec le paquet courant sur la base destinée au redémarrage. Un code 1 bloque ce démarrage. Une politique active ou un niveau automatique encore attaché à un tableau actif ou récupérable exige un paquet de secours compatible. La désactivation de la politique conserve les niveaux en place et ne suffit donc pas à rendre un ancien paquet compatible.

Après un retour autorisé, rétablir la version qui comprend la classification automatique avec les écritures fermées. Procéder à une nouvelle publication après revue si l’organisation réactive cette politique. Les anciennes dérogations sont alors rattachées à la génération de politique précédente. Contrôler les fichiers et les exports sur un compte propriétaire et un compte éditeur avant de rouvrir l’accès.

## Appels du tableau

Laisser `MONAPP_BOARD_CALLS` absent pour désactiver les appels. La valeur `1` autorise une recette en boucle locale avec `localhost`, `127.0.0.1` ou `[::1]`. Une origine publique utilise l’entrée canonique `MONAPP_PUBLIC_ORIGIN` en HTTPS et `MONAPP_SECURE_COOKIES=1`. Le document de visite bloque le micro, la caméra et la capture d’écran. Le proxy relaie l’en-tête `Permissions-Policy` et l’origine du WebSocket. Après un changement de configuration, ouvrir à nouveau le tableau dans le navigateur.

`MONAPP_BOARD_RECORDING=1` active la capture d’écran locale indépendamment des appels. Utiliser les mêmes conditions de boucle locale ou d’origine HTTPS canonique. Le proxy préserve `Permissions-Policy` et la directive `media-src` de MonApp pour l’aperçu. Les captures restent dans la mémoire du navigateur jusqu’au téléchargement ou à l’ajout volontaire au tableau. Les vidéos ajoutées suivent la sauvegarde ordinaire des pièces jointes et restent lisibles par les membres lorsque la capture est désactivée.

Chaque tableau accueille un appel de quatre comptes au plus. Un processus peut accueillir 32 appels. Le propriétaire ou l’éditeur qui a ouvert l’appel doit rester connecté avec un droit d’édition. Le redémarrage termine les appels. En connexion directe, les adresses de connexion peuvent être visibles des autres participants. [WebRTC](https://www.w3.org/TR/webrtc/) · [Capture d’écran](https://www.w3.org/TR/screen-capture/)

Pour relayer les pistes entre réseaux, fournir jusqu’à quatre URL TURN séparées par des virgules dans `MONAPP_CALL_TURN_URLS`, et une valeur secrète aléatoire de 32 à 128 caractères compatibles Base64URL dans `MONAPP_CALL_TURN_SECRET`. Renseigner la même valeur dans le coffre de MonApp et dans la configuration `static-auth-secret` du relais coturn en mode `use-auth-secret`. Les navigateurs reçoivent des identifiants propres à chaque participant, renouvelés pendant l’appel pour les nouvelles liaisons et valides au plus quinze minutes. La durée tient compte de l’expiration de la session ou de la preuve SSO. Après un retrait de droits, une autorisation déjà délivrée au relais peut rester valide jusqu’à son échéance. En cas de changement de réseau, rejoindre de nouveau l’appel pour recréer la liaison média. Vérifier l’horloge, les certificats, les limites d’allocation et les réseaux de destination autorisés sur le relais. Qualifier une paire de candidats relayés et le débit depuis les réseaux participants avant ouverture. [Authentification TURN de coturn](https://github.com/coturn/coturn/blob/master/man/man1/turnserver.1)

## Transcription des vidéos jointes

Configurer `MONAPP_TRANSCRIPTION_CONFIG` avec le chemin absolu d’un manifeste JSON local. Le manifeste contient les trois entrées `ffmpeg`, `whisper` et `model`. Pour chacune, `path` est relatif au dossier du manifeste et `sha256` contient les 64 chiffres hexadécimaux de son empreinte. L’instance vérifie les trois empreintes au démarrage. Elle accepte une origine HTTPS canonique avec cookies sécurisés ou une recette en boucle locale. [FFmpeg](https://ffmpeg.org/download.html) · [Whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases) · [Poids du modèle](https://huggingface.co/ggerganov/whisper.cpp)

Installer les exécutables, leurs bibliothèques et le modèle dans un dossier en lecture seule pour le compte de service. Employer le dossier temporaire privé de l’instance sur son volume protégé et limiter les processus de traitement au réseau local requis par l’instance. Les fichiers temporaires sont retirés à la fin normale, à l’annulation ou au dépassement du délai. Après un arrêt brutal, vérifier les dossiers temporaires `monapp-transcript-*` appartenant à l’instance. L’instance traite une demande à la fois, avec un délai de calcul de 100 secondes. Configurer le proxy et les délais de lecture en conséquence pour la demande autorisée.

## Mise à niveau des activités

Le premier démarrage Matrice et Quiz met à niveau les tables d’activités en une transaction. Sauvegarder la base au préalable avec la procédure habituelle. Pour une base qui contient ces formats, choisir un binaire de secours qui interprète leurs résultats et leurs contrôles. Une restauration de l’archive antérieure reprend l’état de la sauvegarde et les écritures suivantes suivent la procédure de reprise.

Le build Sondages reconstruit le groupe de tables d’activité en gardant les clés étrangères actives. La migration conserve les bulletins, les invitations et leurs sessions. Après enregistrement du premier sondage, utiliser un paquet de secours compatible avec ce format ou une sauvegarde antérieure avec sa procédure de reprise. [Recette de migration](../../.local/recette-migration-sondage-b16c25fa.json)

## Invitations d’activité sans compte

Activer `MONAPP_ACTIVITY_AUDIENCE=1` sur une instance équipée d’une origine canonique HTTPS et de `MONAPP_SECURE_COOKIES=1`. Dans un tableau personnel, le propriétaire ouvre une activité puis **Participation sans compte**. Le code de 10 caractères, le lien et le QR apparaissent à la création. La durée est comprise entre 5 et 60 minutes. Une invitation donne accès à une seule activité. Après clôture, les personnes déjà admises peuvent consulter les résultats jusqu’à échéance ou retrait. Retirer l’invitation ferme les sessions et conserve les réponses acquittées dans le décompte.

En recette synthétique, `MONAPP_AUDIENCE_QUIZ_RANKING=1` active la liaison d’une invitation à un classement de quiz multi-manches. Le réglage est désactivé par défaut et dépend de l’audience HTTPS. Le propriétaire qui anime ouvre **Participation sans compte** dans le panneau du quiz pour créer l’invitation ou la faire avancer à la manche suivante. Il lie l’invitation pendant une manche ouverte et confirme le classement invité séparément au cadre final. Les manches à bonus exigent une preuve de points de chaque bulletin éligible à sa dernière version. Après un retour d’image, un refus `activity_audience_ranking_bonus_proof_missing` maintient le classement invité privé. Les résultats ordinaires et le classement membre suivent leurs propres gardes. [Recette du classement invité](../../specs/008-classement-quiz-invite/quickstart.md)

Après restauration d’une sauvegarde antérieure à un retrait, conserver ce classement désactivé tant que l’invitation restaurée pourrait rouvrir l’accès. Avant de le réactiver, vérifier l’expiration effective ou appliquer les retraits intervenus depuis la sauvegarde à partir de la preuve d’exploitation. L’autorisation d’ouvrir la fonction à des audiences réelles et la qualification des images de retour suivent les validations de la spécification. [Décisions à valider](../../specs/008-classement-quiz-invite/spec.md#décisions-à-faire-approuver-avant-louverture-à-de-vraies-audiences)

Sauvegarder avant d’activer le classement invité sur une image qui groupe les preuves de bonus. Un retour à `1c84572` laisse les classements figés consultables tant que l’invitation reste valide. Pour publier un brouillon qui contient déjà des preuves groupées, reprendre sur une image capable de les lire. Si le binaire précédent a accepté un bulletin avec une preuve manquante ou périmée, une nouvelle correction doit respecter les droits et l’échéance de la manche pour produire une preuve valide. Après l’échéance, le classement invité reste privé. [Recette sur les images exactes](https://github.com/jpfroud/monapp/blob/70040ccd/docs/plans/current.md#préversion-02bba30-pour-la-recette-en-parallèle)

Avant un retour à une version antérieure aux invitations sans compte, clore avec le binaire actuel les activités ouvertes qui ont reçu des réponses invitées. Retirer ensuite leurs invitations et vérifier que `board_activity_audiences` ne contient plus d’accès actif. La garde SQLite refuse une clôture qui omettrait les bulletins invités. Le binaire de secours doit savoir lire les formats d’activité employés. Sauvegarder avant le retour et vérifier le décompte restitué.

## Service partagé sur Docker ou OpenShift

L’image de production installe les dépendances verrouillées et compile l’interface dans une étape distincte. Le conteneur écoute sur le port 4173 avec un UID non privilégié. La base et son journal résident dans le volume monté sur `/var/lib/monapp`. Le serveur crée une nouvelle base avec les droits `0660` et un umask de `0007`. SQLite applique les droits de la base aux fichiers WAL et SHM. Le groupe du volume doit conserver l’accès en écriture après un changement d’UID. [Images et UID OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html-single/images/images#images-create-guide-openshift_create-images)

Pour un accès partagé, terminer TLS sur le proxy ou la Route OpenShift. Configurer `MONAPP_PUBLIC_ORIGIN` avec l’origine HTTPS canonique et `MONAPP_SECURE_COOKIES=1`. Les requêtes du proxy, les WebSockets et les sondes de disponibilité préservent le `Host` canonique. La configuration Docker Compose de recette locale publie le port uniquement sur la boucle locale. [Modèle OpenShift](../../openshift/README.md)

**Sans proxy, Canevif peut servir le HTTPS lui-même.** C’est éteint par défaut, et prévu pour une petite installation, comme celle de Windows.

| Réglage | Effet |
|---|---|
| `MONAPP_HTTPS=1` | HTTPS sur le port habituel, TLS 1.2 au moins. Demande `MONAPP_PUBLIC_ORIGIN` et `MONAPP_SECURE_COOKIES=1` ; refusé avec `MONAPP_ROLLING=1` |
| `MONAPP_HTTPS_CERT_FILE` et `MONAPP_HTTPS_KEY_FILE` | Votre certificat, avec sa chaîne, et sa clé sans mot de passe, au format PEM. Ils vont ensemble |

- Sans certificat fourni, Canevif en fabrique un pour le nom de l’adresse publique. Il vaut un an environ et se renouvelle seul 30 jours avant sa fin ; le navigateur avertit alors de nouveau. Clé et certificat sont dans un seul fichier du volume, `monapp.sqlite.https.pem`, ou `https.pem` avec PostgreSQL, que seul le compte de Canevif peut lire. Le supprimer en fait fabriquer un autre au démarrage.
- Un certificat fourni est relu dans les six heures après son remplacement. S’il ne convient pas, l’ancien continue et le journal le dit ; au démarrage, Canevif s’arrête. Dans ses 30 derniers jours, le journal donne sa date de fin.
- Un changement de l’adresse publique fabrique un nouveau certificat. Une copie du volume contient la clé : la protéger comme la base. La sauvegarde de la base, elle, ne contient pas le certificat ; perdu, il se refabrique.

Le serveur garde une connexion HTTP inactive 310 secondes. Le relais d’OpenShift garde les siennes 300 secondes, plus 5 secondes d’inspection : il ferme donc le premier, sans risquer de réutiliser une connexion que le serveur ferme au même instant et de répondre 502. Devant un autre relais, garder son délai d’inactivité sous 310 secondes. Un client dispose toujours de 60 secondes pour envoyer ses en-têtes. À l’arrêt, le serveur termine les requêtes en cours, puis ferme aussitôt les connexions restantes. [Délais du relais OpenShift](https://docs.okd.io/latest/networking/networking_operators/ingress-operator.html)

SQLite WAL utilise un système de fichiers POSIX sur un volume local ou bloc. Déployer une seule réplique et remplacer le processus lors de la mise à jour avant de remonter le même volume. Une sauvegarde indépendante est nécessaire pour la reprise sur un deuxième volume. Qualifier les performances et le cycle sauvegarde, restauration et retour sur le stockage choisi avant l’ouverture du service partagé. [SQLite WAL](https://www.sqlite.org/wal.html)

Depuis le conteneur, `node scripts/backup.mjs --db /var/lib/monapp/monapp.sqlite --out /var/lib/monapp/sauvegarde.sqlite` réalise la sauvegarde SQLite. Utiliser un nom dédié à chaque capture et copier le résultat vers le stockage de sauvegarde protégé. Rejouer la restauration dans un volume distinct avant de démarrer le service dessus. La copie restaurée `monapp.sqlite` doit être en mode `0660` avec le groupe du volume cible. Vérifier la cohérence et les accès avant de rediriger le trafic.

Le workflow conteneur lance la construction Linux puis la recette de l’image avec un UID arbitraire, un répertoire racine en lecture seule et un volume de test. La recette couvre l’API, WebSocket, un redémarrage avec changement d’UID, la reprise après arrêt forcé et la restauration d’une sauvegarde sur un autre volume. L’admission SCC, la classe de stockage et la Route sont à vérifier sur le cluster cible. [Workflow Linux](../../.github/workflows/container.yml)

### Qualification avant ouverture du service

| Sujet | Décision / procédure / preuve |
|---|---|
| Environnements et droits | À définir ; dev/test séparés de préprod/prod |
| Déploiement | Identité de l'artefact/digest, promotion, approbateur |
| Configuration et secrets | Coffre autorisé, rotation, aucun secret dans Git |
| Logs/métriques/traces | Données minimisées, alertes, tableaux de bord |
| SLO, RTO, RPO | Objectifs mesurables approuvés |
| Sauvegarde | Périmètre, chiffrement, rétention, test de restauration |
| Migrations | Compatibilité, préconditions, tests, plan de retour arrière |
| Rollback | Procédure testée, impact sur données, dernier artefact sain |
| Incidents | Responsable, alerte, escalade, communication, postmortem |
| Vulnérabilités | Veille, triage, SLA, CVE→PR→build→promotion→preuve |
| Continuité | Dépendances externes, renouvellement certificats, coûts, fin de contrat |

Exécuter une restauration en environnement isolé et un exercice de retour arrière. Ne pas utiliser une base réelle sans autorisation. Journaliser les interventions, versions et preuves.

### Création de notes depuis un script

`MONAPP_BOARD_NOTE_API=1` autorise le propriétaire d’un tableau personnel à créer des jetons d’écriture à durée limitée. Sur une installation partagée, ajouter l’option à l’environnement du conteneur avec l’origine HTTPS canonique et les cookies sécurisés. Sans origine publique, les routes de jetons s’utilisent uniquement sur l’interface de boucle locale. Appliquer le changement au prochain démarrage. La désactivation ferme les routes et les anciens jetons conservent leur échéance d’une heure. Si une sauvegarde restaurée pourrait contenir des jetons encore valides, attendre leur expiration ou les retirer avant de rouvrir l’API. [Contrat de création](../project/api-lecture.md#création-de-notes-par-un-script)

## Rétention des archives d’organisation

Dans **Espaces de travail**, sélectionnez l’organisation puis ouvrez **Rétention et gel des archives**. La confirmation est explicite et le journal d’audit indique la pose ou la levée du gel. Après une modification concurrente, la liste est actualisée avant toute nouvelle confirmation.

Le propriétaire de l’organisation utilise une session active, l’en-tête `X-MonApp-Account` avec son identifiant et la preuve SSO courante si l’organisation en exige une.

| Requête | Résultat |
| --- | --- |
| `GET /api/organizations/{organisation}/retention?limit=20` | `boards` et `nextCursor`. Chaque archive donne son nom, sa date, son échéance de restauration standard à 90 jours et sa version pour modifier le gel. Un tableau restauré dont le gel reste actif figure aussi dans le résultat. `cursor` reprend la page suivante. |
| `PUT /api/organizations/{organisation}/retention/{tableau}` | Corps JSON `{"held":true,"expectedVersion":4}`. Renvoie `board` avec l’état et la version courants. Utiliser `held:false` pour lever un gel. Après `409`, relire le tableau avant de confirmer l’action. |

Le gel protège les pièces jointes et les versions déjà stockées, y compris les versions automatiques. Une suppression antérieure reste définitive. Les droits et l’échéance ordinaire de restauration s’appliquent toujours. La procédure conserve le gel après une restauration et journalise sa pose ou sa levée. L’appel de levée n’efface aucune donnée. La maintenance ordinaire peut ensuite reprendre pour les contenus qui dépassent leur échéance. Les quotas de versions et de fichiers continuent de compter les données conservées.

Pour revenir à un paquet précédent avec un gel actif, garder un volume sauvegardé et isolé. Les gardes SQLite font échouer un ancien nettoyage qui toucherait une archive gelée. Le paquet compatible reprend les nettoyages en sautant les données protégées. [Parcours de référence des archives](https://help.miro.com/hc/en-us/articles/38445082353426-Manage-boards-in-the-Trash-view)

## Modèles de tableaux

Les modèles publiés sont dans la même base que les tableaux, à l’état `archived = 4`, sous `template:user:<compte>:…` ou `template:space:<espace>:…`. La sauvegarde ordinaire les contient. Un paquet précédent les ignore et les laisse intacts. Les modèles livrés sont des fichiers de `server/templates` : un fichier invalide empêche le serveur de démarrer, avec son nom dans le message. Pour voir ceux d’un espace, sur une sauvegarde ouverte en lecture seule :

```sql
SELECT id, name, owner_id AS auteur, created_at FROM boards WHERE archived = 4 AND id LIKE 'template:space:<espace>:%' ORDER BY created_at;
```

## Bibliothèque de contenu

Chaque compte garde ses contenus dans la même base que les tableaux, à l’état `archived = 3`. La sauvegarde ordinaire les contient. Un paquet précédent les ignore et les laisse intacts.

Un contenu copié depuis une organisation reste au compte qui l’a gardé, même après son départ, et la rétention de l’organisation ne l’atteint pas. Pour savoir quelles copies existent, sur une sauvegarde ouverte en lecture seule :

```sql
SELECT b.id AS contenu, b.owner_id AS compte, b.created_at AS date, json_extract(a.payload, '$.boardId') AS tableau
FROM boards b JOIN board_objects a ON a.board_id = b.id AND a.id = 'about'
WHERE b.archived = 3 AND json_extract(a.payload, '$.organizationId') = '<organisation>'
ORDER BY b.created_at;
```

Les effacer demande l’accord de la personne responsable des données et une sauvegarde vérifiée. Service arrêté, dans une transaction et dans cet ordre, pour chaque contenu trouvé :

```sql
DELETE FROM board_objects WHERE board_id = '<contenu>';
DELETE FROM boards WHERE id = '<contenu>' AND archived = 3;
```

Un contenu déjà posé dans un tableau est devenu un contenu de ce tableau : ces requêtes ne le retirent pas.
