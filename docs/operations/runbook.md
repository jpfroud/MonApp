# Runbook exploitation — Canevif

Canevif est un processus Node et une base PostgreSQL : [installer, sauvegarder, restaurer](postgresql.md). La préproduction partagée et la production restent à configurer.

## Configuration locale

`pnpm start` sert `dist/` et les API. `PORT` vaut `4173`, `HOST` vaut `127.0.0.1`. `CANEVIF_DB` est l’adresse de la base, obligatoire. Sur un poste de développement, `pnpm dev` démarre une base dans `.local/postgres` ; `scripts/dev-database.sh` fait de même et écrit son adresse. Les tests démarrent leurs propres bases et serveurs. Pour arrêter l’instance locale, utiliser `Ctrl+C` dans son terminal.

Les images importées depuis l’app sont intégrées au tableau. L’application refuse les nouvelles URL d’images distantes. Un seul Canevif sert la base, sauf avec l’installation à [plusieurs pods](plusieurs-pods.md). Avant un accès partagé, définir le stockage de la base, les plafonds de stockage et la rotation des historiques, vérifier TLS et la politique d’identité, puis activer `CANEVIF_SECURE_COOKIES=1`. Le partage direct par adresse est réservé au mode local avec identités de test. En mode cookie sécurisé, utiliser des invitations à usage unique.

Le serveur regroupe par défaut les modifications WebSocket individuelles de texte ou de position des notes à la racine dans les salles d’au moins 24 connexions. Il suspend le regroupement pendant une présentation partagée, un atelier privé ou une session en sous-groupes. Il vérifie la session, les droits et la preuve SSO requise pour chaque écriture. Le serveur confirme les opérations après la validation de la transaction, écrite sur disque. Pour revenir aux écritures unitaires, définir `CANEVIF_CANVAS_WRITE_BATCHING=0` et redémarrer le service. Retirer cette variable puis redémarrer rétablit le regroupement sans migration.

Les membres d’un tableau voient qui a réagi à un post-it. `CANEVIF_STICKY_REACTION_NAMES=0` retire ces noms au prochain démarrage ; les réactions et leurs nombres restent.

`CANEVIF_DEFAULT_LANGUAGE` fixe la langue de repli, par exemple `en`. Elle sert quand la personne n’a rien choisi et que son navigateur ne demande aucune langue offerte. Sans ce réglage, c’est le français. Une valeur qui n’est pas un code de langue arrête le démarrage ; une langue absente de l’installation laisse le français.
 Une langue encore inachevée posée ici s’affiche d’office, avec du français dedans : à éviter tant que la liste dit « in progress ».

## Installer le paquet de livraison

Vérifier l’inventaire SHA-256 de `canevif-production`, puis installer ses dépendances avec `pnpm install --prod --frozen-lockfile --ignore-scripts`. Le paquet contient `dist`, `server`, les fichiers pnpm et l’outil du schéma, `server/postgres/manage.mjs`. Installer le schéma avec `manage.mjs migrate`, puis lancer Canevif avec `NODE_ENV=production`, `CANEVIF_DB` sur l’adresse de la base et l’écoute sur l’interface privée du proxy. Le contrôle `runtime-package` de la CI vérifie le paquet depuis un dossier vierge, installe le schéma d’une base neuve et le lance.

Configurer `CANEVIF_PUBLIC_ORIGIN` avec l’origine HTTPS canonique de l’installation. Inclure le port uniquement s’il diffère de 443. Le proxy termine TLS, conserve l’en-tête `Host` et transmet `Origin` et la mise à niveau WebSocket. L’API et WebSocket contrôlent l’hôte et l’origine déclarée. Un client natif peut omettre `Origin` et conserve l’obligation d’utiliser l’hôte public. Les en-têtes d’hôte et de schéma transmis par un proxy restent hors de la décision d’origine.

Pour appliquer les limites de connexion par adresse client derrière le proxy, configurer `CANEVIF_TRUSTED_PROXY_IPS` avec les adresses IP exactes des pairs immédiats, séparées par une virgule. Le proxy remplace `X-Forwarded-For` par l’adresse client vérifiée et retire `Forwarded` et `X-Real-IP`. Sans adresse client unique et valide fournie par un pair autorisé, les limites utilisent l’adresse de la connexion au serveur. Protéger l’accès direct à l’interface privée du serveur. 

Pour ouvrir la lecture par lien visiteur sur les tableaux personnels, configurer `CANEVIF_VISITOR_LINKS=1` avec l’origine HTTPS canonique et `CANEVIF_SECURE_COOKIES=1`. Le propriétaire peut donner un lien pour une durée ou jusqu’à une date, un an au plus, et le retirer depuis **Partager**. Sur le tableau d’une organisation, la durée reste sous le maximum de celle-ci, sept jours au départ. Avec la connexion obligatoire, une installation de plus est nécessaire : [les trois gestes](administration-avancee.md#ouvrir-les-visiteurs-sous-connexion-obligatoire). Le retrait, l’expiration, le transfert et l’archivage ferment les sessions visiteur correspondantes. Le contrôle local vérifie le refus intersite et la séparation du cookie de membre. 

Le propriétaire retrouve l’adresse du lien à chaque ouverture de **Partager**. Elle n’est jamais enregistrée : le serveur la recalcule avec une clé qu’il crée au premier lien, dans le fichier `visitor-link-key` du volume de Canevif, lisible par son seul compte. La sauvegarde de la base ne la contient pas : [la copier à part](postgresql.md#sauvegarder-et-restaurer), et garder les deux en lieu sûr. Avec plusieurs pods, la clé vient d’un Secret commun : [les clés communes](postgresql.md#les-clés-communes). Il n’y a rien à gérer avec un seul : si ce fichier manque, après une restauration par exemple, les liens en service continuent d’ouvrir et la fenêtre propose d’en créer un nouveau pour pouvoir le copier. Une copie de la base confiée à quelqu’un d’autre, pour un essai par exemple, part sans ce fichier. S’il a pu être lu avec la base : retirer les liens en service, puis `docker compose exec canevif node -e "require('fs').rmSync('/var/lib/canevif/visitor-link-key')" && docker compose restart canevif`, avec les `-f` habituels. Le serveur garde la clé en mémoire et une clé neuve ne ferme pas les liens déjà donnés : les deux étapes comptent.

Le modèle OpenShift standard active cette option par défaut depuis le 24 décembre 2026. Le serveur seul, hors du modèle, la garde éteinte. Après la mise à jour du Deployment, créer un lien sur un tableau personnel, vérifier la lecture dans une fenêtre sans session membre, retirer le lien et vérifier que l’accès est fermé. Pour désactiver l’option à l’échelle du projet, mettre `CANEVIF_VISITOR_LINKS=0` et `CANEVIF_VISITOR_CONTRIBUTION=0` dans les réglages, puis appliquer. Révoquer les liens à retirer durablement avant cette désactivation, car les liens encore valides restent enregistrés. [Modèle OpenShift](../../kubernetes/README.md#installer)

Le propriétaire peut exiger une phrase secrète de 12 caractères visibles au moins et de 256 octets UTF‑8 au plus. Transmettre la phrase séparément. Le serveur garde un sel aléatoire et une empreinte scrypt et vérifie la phrase exacte, espaces compris. Deux dérivations peuvent se dérouler en même temps et les tentatives sont limitées par source et par lien. Le retrait et la recréation donnent un nouveau lien et ferment les sessions de l’ancien. Un paquet qui précède le format protégé sert les liens ordinaires et refuse les liens protégés. Reprendre un paquet compatible pour rétablir ces visites. [Paramètres scrypt](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt)

`CANEVIF_FILES_MAX_MIB` règle la place des fichiers joints pour toute l’installation : un nombre de Mio de 64 à 1048576, 512 sans réglage. Ils sont dans la base : la prévoir, avec ses sauvegardes. Un espace seul, ou seul à avoir des fichiers, dispose de toute cette place ; de même un compte seul. Sinon, un espace, ou un compte hors de tout espace, qui dépasse le quart de cette place laisse le dernier quart aux autres. Rien de déjà posé n’est retiré : au-delà de sa part, il faut relever le nombre ou retirer des fichiers pour en ajouter.

`CANEVIF_VERSION_EMBEDS=1` active la publication d’une version nommée d’un tableau personnel, avec `CANEVIF_PUBLIC_ORIGIN` en HTTPS et `CANEVIF_SECURE_COOKIES=1`. Le propriétaire choisit l’origine HTTPS parente dans l’aperçu de la version. Le proxy préserve la politique `Content-Security-Policy`, `Cache-Control: no-store` et `Referrer-Policy` propres à `/embed/`. Garder les en-têtes `Authorization` hors des journaux de `/api/embeds/`. Le retrait invalide les nouvelles lectures et le lecteur en ligne vérifie son accès toutes les huit secondes. Tester les sites parent autorisé et refusé avec le même paquet avant d’activer l’option sur une installation partagée. [Politique de cadrage](https://www.w3.org/TR/CSP3/#directive-frame-ancestors)

`CANEVIF_LIVE_BOARD_EMBEDS=1` active séparément l’intégration du tableau personnel courant en lecture seule, avec la même origine publique HTTPS et les cookies sécurisés pour la gestion par le propriétaire. Activer la variable uniquement sur les installations où cette publication est attendue. Le propriétaire choisit le site parent HTTPS et la durée depuis les options du tableau. La validation TLS et de cadrage reste nécessaire sur le proxy de déploiement.

Préserver les en-têtes de `/embed/live/` et de `/api/embeds/live/`, dont `Content-Security-Policy`, `Cache-Control`, `ETag` et `X-Canevif-View-Lease-Ms`. Retirer `Authorization` des journaux. Le navigateur conserve le jeton en mémoire après avoir effacé le fragment de l’adresse. Le jeton autorise une lecture directe de la projection et le navigateur applique séparément la restriction d’origine parente.

La projection limite l’inspection à 2 000 objets et 4 Mio, avec un maximum de 128 Kio par objet inspecté et 2 Mio pour le résultat. Si le tableau dépasse les limites de projection, la lecture est refusée jusqu’à rechargement sur un tableau compatible. Le navigateur relit toutes les quatre secondes et retire la scène en huit secondes au maximum après la dernière autorisation.

Désactiver `CANEVIF_LIVE_BOARD_EMBEDS` ou revenir à un paquet antérieur ferme les routes en direct. Les versions figées ont leur propre option. Réactiver le direct permet de retrouver les publications encore valides. Retirer les publications concernées avant la bascule si elles doivent rester inaccessibles lors d’une réactivation.

Servir `/sw.js`, `/offline.html`, `/manifest.webmanifest` et les icônes depuis le même paquet que le site. Laisser le navigateur revalider le service worker et le manifeste quand le paquet change. Les ressources avec empreinte dans `/assets` conservent leur cache public immuable. 

Avant un retour à un paquet antérieur aux copies de cadres de groupe, laisser les onglets synchroniser leurs actions groupées. Les brouillons chiffrés de création et de suppression groupées utilisent les messages `op-batch-create` et `op-batch-delete` et demandent un paquet compatible pour être rejoués. Les copies déjà confirmées utilisent le stockage d’objets du tableau. [Rejeu des copies](../interne/journal-des-essais.md#copies-du-contenu-dun-cadre-pour-les-groupes)

## Contribution visiteur par lien

Sur un projet d’essai, ajouter `CANEVIF_VISITOR_CONTRIBUTION=1` à la configuration HTTPS des liens visiteurs. Dans le modèle OpenShift, les deux paramètres valent `1` par défaut : `CANEVIF_VISITOR_CONTRIBUTION=0` limite les liens à la lecture. Le rendu géré des appels de groupe refuse la contribution lorsque les liens visiteurs sont désactivés.

Dans **Partager**, le propriétaire choisit **Peut modifier** pour **Toute autre personne avec le lien** : le lien est créé aussitôt. Passer ensuite de **Peut voir** à **Peut modifier**, ou l’inverse, garde la même adresse et vaut tout de suite, sans sortir les visiteurs présents : toute personne qui a reçu le lien change de droit. Seul **Aucun accès** ou un nouveau lien rend l’adresse inutilisable. Une image antérieure refuse un lien dont le droit a changé ; il rouvre au retour de l’image à jour. Les visiteurs travaillent alors dans la même coquille que les membres : ils créent, modifient, déplacent, copient et suppriment des post-it, textes, formes, connecteurs, dessins, images, tableaux, zones et cartes mentales. Restent fermés les objets verrouillés, les copies liées, les fichiers joints, les maquettes et les cartes dépendantes. Un texte qui contient un lien garde ses mots ; seul son style change et l’adresse n’est montrée qu’aux membres. Les étiquettes, la bordure et le format d’un post-it déjà posé attendent l’option V13. Chaque visiteur annule et rétablit ses propres gestes. Les membres voient chaque action confirmée sous un pseudonyme dans l’historique. Les écritures sont suspendues pendant une manche privée. Un tableau accepte les ajouts des visiteurs jusqu’à 14 Mio de lecture, mises en forme comprises, ou 9 000 objets, et un lien enregistre au plus 256 Mio ; au-delà, le visiteur lit pourquoi. Un nouveau lien règle la limite du lien ; un tableau plein le reste tant que son contenu n’est pas allégé. Les outils que l’animation retire aux participants disparaissent aussi chez les visiteurs. **Avant de garder ou d’activer la contribution avec cette version, retirer les liens de contribution ouverts auparavant** : ils reçoivent eux aussi le droit de modifier et de supprimer tout objet ouvert, plus large que celui annoncé à leur création. Sur une installation d’essai, vérifier dans un navigateur sans compte la convergence avec un membre, la reprise après redémarrage du Pod et le retrait des accès par le propriétaire. La vérification OpenShift partagée reste à réaliser. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md) · [Fiche du lot visiteur](../../specs/018-experience-mural/lots/11-visiteur.md)

Dans **Partager**, **Réglages avancés**, **Capacité du lien**, le propriétaire choisit 50 ou 120 visiteurs à la création. Les liens ordinaires démarrent à 50. Une place est liée à la session jusqu’à son expiration ou jusqu’à **Fermer la visite**. Un lien plein répond `visitor_session_limit`. Un refus de cadence utilise ses propres codes. Pour un lien protégé, répartir l’admission sur des vagues qui respectent 20 vérifications par adresse et 60 par lien chaque minute, avec deux dérivations simultanées par processus. Valider les adresses observées derrière la Route avant les mesures. [Essai à grand atelier](../../specs/015-contribution-visiteur/quickstart.md#t011b--ouvrir-un-atelier-de-120-invités)

Le binaire précédent garde les sessions déjà admises et limite les nouvelles à 50 par lien. Un retour ultérieur au candidat restaure le choix de 120 pour un lien encore valable. Pour fermer les visites pendant un retour, retirer le lien avant de remplacer l’image, puis sauvegarder cet état et vérifier le refus de l’ancien lien. Rouvrir le dialogue **Partager** pendant un changement de version pour relire les options du serveur courant.

Sur un tableau d’organisation, ouvrir **Liens visiteurs de l’organisation** depuis la gestion de l’organisation. Le propriétaire de l’organisation choisit **Lecture seule** ou **Lecture et contribution** pour les classifications publiées sélectionnées. Un mode **Fermé**, un SSO obligatoire ou un niveau restrictif ferme le partage. Pour retirer tous les liens d’une organisation, enregistrer le mode **Fermé**. Le changement révoque les liens en cours et conserve les contributions confirmées. [Contrat de politique](../../specs/015-contribution-visiteur/contracts/contribution.md#politique-dorganisation)

Tous les visiteurs, en lecture seule compris, reçoivent les changements simples de texte et de géométrie sur la connexion WebSocket ouverte. Sur une installation d’essai, vérifier une ouverture sans compte, une mise à jour dans chaque sens, le retrait du lien et une nouvelle lecture complète après reconnexion ou changement d’apparence. Déplacer ou redimensionner, comme le texte simple d’un membre, ne doit pas déclencher de lecture complète ; le texte d’un visiteur, créer, supprimer, mettre en forme ou changer un connecteur en déclenche une par page, environ une par seconde au plus. Si le serveur renvoie `429`, le navigateur respecte `Retry-After` ou attend la fenêtre de 60 secondes en son absence. Une instance accepte au plus 512 liaisons de visiteurs, dont 384 en lecture seule ; au-delà, la page relit le tableau toutes les dix secondes. Les pages ouvertes avant cette version gardent leur parcours de lecture. Quand la contribution est désactivée sur l’instance, les liens en lecture seule relisent aussi le tableau toutes les dix secondes. Le système vérifie de nouveau le droit et l’état du tableau au moment du rattrapage. Une attestation est propre à une connexion. Le retour à l’ancien binaire conserve les écritures confirmées sur le même volume SQLite. [Scénarios et résultats](https://github.com/jpfroud/monapp/blob/70040ccd/docs/plans/current.md#priorité-du-4-décembre--partage-sans-compte)

Avec un lien **Peut modifier**, visiteurs et membres se voient : nom affiché, curseur, vue de la personne suivie. Un lien **Peut voir** ne montre personne et n’apprend rien des présents. Sur une installation d’essai, ouvrir une visite de chaque sorte à côté d’un membre, suivre dans les deux sens, démarrer une manche privée puis retirer le lien : les curseurs se cachent pendant la manche, la personne disparaît au retrait. Rien de tout cela n’est enregistré ; un redémarrage du serveur donne de nouveaux identifiants.

Dans un navigateur contributeur sans compte, ouvrir un post-it au double-clic puis mettre en forme une sélection. Quand un texte contient un lien, le serveur refuse sa réécriture, conserve le lien et retire sa destination de tout ce que la page reçoit. Vérifier avec un membre qui a le droit de voir cette destination. Si la confirmation est perdue, un réessai de la même commande renvoie le reçu existant. Les formats du nouveau journal sont écartés par le binaire précédent pendant un retour de version. La sauvegarde restaurée conserve la scène et les liens. 

Dans un navigateur contributeur compatible, l’outil **Texte** place une zone de texte. Vérifier la saisie, le déplacement et la mise en forme depuis un second navigateur membre, puis le rechargement. Au retour d’un binaire qui gère le texte libre vers `f6a99ee`, les zones confirmées restent visibles. Le binaire précédent écarte les actions de texte libre de la visite. Tester le volume sauvegardé avec une création annulée en attente de rétablissement. Une nouvelle écriture de post-it sur ce volume recrée un historique que la version à jour peut reprendre. [Vérification de retour](../../specs/015-contribution-visiteur/quickstart.md)

Le contrôle de **Formes** couvre un rectangle et une ellipse, leur déplacement et le redimensionnement par les coins. Après redémarrage, la même session retrouve les reçus confirmés. Un retour à `a4ec6c0` conserve les formes enregistrées et écarte le rétablissement d’une création annulée. Après restauration sur le candidat, ce rétablissement crée une nouvelle incarnation. Vérifier le refus après retrait du lien et l’état inchangé du tableau. 

Pour ouvrir la discussion aux invités, le propriétaire choisit **Peut modifier** pour **Toute autre personne avec le lien**, puis coche **Autoriser les commentaires visiteurs** sous **Réglages avancés**. Vérifier **Commenter la note** sur un post-it depuis un contexte sans compte, puis **Commentaires des invités** dans le menu membre. Choisir **Aucun accès** et vérifier la fermeture de l’accès de l’invité ainsi que la conservation du message côté membre. Tester le retour de version puis la restauration sur un volume synthétique avec un fil confirmé et un lien révoqué. La version antérieure à cette option ignore les données du fil. Le candidat les retrouve au redémarrage sur le même volume. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md#t008c3e--commenter-un-post-it-pendant-une-visite)

En contribution, vérifier l’outil **Formes et connecteurs** depuis un contexte invité, puis le rendu côté membre et dans une lecture seule. Déplacer une extrémité et confirmer que la flèche suit. Après un redémarrage, vérifier le reçu depuis la même visite. Tester la révocation et le retour de version sur une base synthétique qui contient une liaison publiée et une autre annulée. La liaison publiée reste visible sur l’ancien binaire et les actions réservées à l’historique v9 y sont refusées. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md#t008c3f--relier-deux-objets-pendant-une-visite)

Pour qualifier l’apparence, sélectionner un connecteur autorisé en tant que contributeur. Modifier le libellé et le trait, puis vérifier le rendu chez un membre, un autre invité et un lecteur. Annuler une modification qui avait donné une valeur explicite à un champ initialement absent. Après redémarrage, vérifier le reçu depuis la même visite. Au retour à la version v9, les styles confirmés sont visibles et le rejeu de leurs commandes est refusé. La restauration v10 revalide les générations avant un rejeu. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md#t008c3g--modifier-un-connecteur-pendant-une-visite)

Le visiteur contributeur peut retirer un post-it autonome. La récupération native garde la note et son format jusqu’à 30 minutes selon les budgets applicables. Un membre éditeur peut retrouver la suppression dans le journal après avoir fermé le lien. Vérifier la révision, le contenu et la génération restaurée sur la sauvegarde, puis le refus d’une récupération expirée. [Parcours de vérification](../../specs/015-contribution-visiteur/quickstart.md#t008c3h--supprimer-un-post-it-pendant-une-visite)

Les quatre réglages d’apparence V13 disposent de leur propre commutateur `CANEVIF_VISITOR_HISTORY_V13_STYLES`, à 0 par défaut pendant la transition. Une suspension de ce commutateur préserve la contribution visiteur, la consultation des styles confirmés, les reçus, l’annulation et le rétablissement. Seule la pose initiale des quatre champs est suspendue. La [procédure V13 consolidée](../../specs/015-contribution-visiteur/history-v13-transition.md) décrit la qualification et le retour vers le même paquet.

Avant un retour d’image, sauvegarder la base et retirer les liens contributeurs à fermer durablement depuis le candidat qui les gère. Vérifier qu’une session visiteur ouverte perd son accès et que les post-it confirmés sont toujours présents. Régénérer le modèle avec `CANEVIF_VISITOR_CONTRIBUTION=0` pour suspendre cette fonction. Une suspension conserve les liens contributeurs encore valides. Une réactivation peut rouvrir leur accès, d’où le retrait préalable des liens concernés. [Contrat de contribution](../../specs/015-contribution-visiteur/contracts/contribution.md)

## Accès général par le lien du tableau

Dans **Partager**, sous **Accès par le lien**, le propriétaire choisit qui entre avec son compte et la simple adresse du tableau : **Restreint** (d’office), **Membres de** l’espace de travail, ou **Toute personne ayant un compte**. Ce dernier niveau est éteint par défaut. `CANEVIF_GENERAL_ACCESS_ACCOUNTS=1` sur le conteneur l’allume pour les tableaux personnels seulement ; sur Kubernetes, l’ajouter aux réglages. L’inscription étant libre et l’adresse non vérifiée, l’allumer permet d’ouvrir un tableau à quiconque reçoit son lien : décision du propriétaire de l’installation.

Éteindre le réglage ferme aussitôt l’entrée, sans retirer les personnes déjà entrées ni effacer le choix : le rallumer rouvre les tableaux concernés. Pour une fermeture durable, repasser chaque tableau à « Restreint ». Archiver, déplacer ou céder un tableau le remet à « Restreint ».

Le choix occupe une ligne réservée de `board_invites`, jeton `general:members:` ou `general:accounts:` suivi du tableau, sans nouvelle table. La version précédente ne reconnaît pas ce jeton : après un retour d’image, personne n’entre par ce lien. Une remontée de version rouvre l’entrée sans geste : repasser les tableaux à « Restreint » avant le retour si elle doit rester fermée. La ligne compte alors parmi les invitations actives et disparaît avec « Annuler les invitations en attente ». Le journal d’une organisation inscrit `board.general_access.changed` et `board.general_access.joined`.

## Sauvegarde et restauration

Commandes et précautions : [PostgreSQL](postgresql.md#sauvegarder-et-restaurer). La sauvegarde se fait en service et l’archive est relue en entier. La restauration remplit une base neuve et garde l’ancienne à côté. Le rendu OpenShift en fait une par nuit, gardée dans le cluster ; Compose n’en planifie aucune. La fréquence, la durée, le lieu et les objectifs de reprise reviennent au propriétaire du service.

Une installation partagée doit aussi qualifier le certificat et son renouvellement, la configuration réseau, l’accès à la base et la restauration hors de la machine.

Qualifier le paquet de secours avec les formats susceptibles d’être écrits dans la base et dans les brouillons locaux. Un paquet antérieur aux blocs de code garde leurs lignes en base, mais la vérification isolée a observé le refus de leur import, l’absence de recherche et l’absence de garde de concurrence. Dès qu’un format nouveau est utilisé, assurer la reprise par une version qui le comprend et rejouer son parcours complet. Une restauration à une sauvegarde antérieure impose d’identifier les révisions postérieures et de valider leur récupération avant la réouverture du service.

### Retour avec des contrôles de prototype

Sur des copies synthétiques, le retour de `d94b3b0` à `1c84572` conserve les définitions de case dans le tableau et les copies de version. L’ancienne image accepte les modifications ordinaires. Elle refuse l’import ou le collage enrichi ainsi que le rétablissement d’une case supprimée. Après un tel refus, reprendre sur une image qui reconnaît la définition pour rétablir la case. Garder la sauvegarde et le reçu du test avec les deux digests utilisés. 

### Retour avec des post-it de plus de 8 étiquettes

Un paquet qui précède les couleurs d’étiquettes accepte 8 étiquettes par post-it au lieu de 20. Avant d’y revenir, chercher ces post-it sur une copie en lecture seule, dans les tableaux puis dans les zones publiées, qui gardent leur propre copie :

```sql
SELECT board_id, count(*) AS post_it FROM board_objects
WHERE deleted = 0 AND jsonb_array_length(payload::jsonb -> 'tags') > 8 GROUP BY board_id;

SELECT e.board_id, e.version_id, s.frame_id FROM board_version_embeds e
JOIN board_version_embed_scopes s ON s.embed_id = e.id
JOIN board_versions v ON v.id = e.version_id AND v.board_id = e.board_id
WHERE e.retired_at IS NULL AND e.expires_at > extract(epoch FROM now()) * 1000 AND EXISTS (
  SELECT 1 FROM jsonb_array_elements(v.snapshot::jsonb) o WHERE jsonb_array_length(o -> 'tags') > 8);
```

Sans résultat aux deux, rien à faire : l’ancien paquet ignore les couleurs et les laisse intactes. Une zone publiée trouvée par la seconde requête peut devenir indisponible sous l’ancien paquet, même si le tableau a changé depuis : publier d’abord une version où ces post-it ont 8 étiquettes au plus, ou accepter l’interruption, limitée à 7 jours par l’expiration du lien.

Pour les tableaux trouvés par la première, réduire d’abord ces étiquettes avec le paquet courant, ou prévenir les propriétaires de ces tableaux de **ne pas supprimer ces post-it**. L’ancien paquet accepte la suppression, mais ni l’annulation ni « Récupérer » ne rendent le post-it, et sa copie de récupération expire après 30 minutes ; il faut alors une version du tableau ou la sauvegarde. Il refuse aussi, sans rien effacer, de changer les étiquettes de ces post-it, de les dupliquer, d’importer l’archive de leur tableau et de montrer une zone publiée qui les contient. La remise à niveau rétablit ces fonctions et les couleurs.

## Lire le journal en cas de panne

Le journal d’erreurs ne cite ni texte, ni adresse, ni secret : une ligne donne l’endroit et un code.

| Ligne | Sens | Geste |
|---|---|---|
| `Canevif ne démarre pas : …` | Un réglage ou la base empêche le démarrage | Corriger ce que dit la phrase, puis relancer |
| `… n’est pas compris et reste sans effet` | Un interrupteur vaut autre chose que `0` ou `1` | Écrire `1` ou `0`, puis relancer |
| `database_link_lost` | PostgreSQL ne répond plus. `/api/ready` répond 503, les pages affichent « Hors ligne » | Relancer PostgreSQL. Canevif se reconnecte seul et reprend ce que les pages gardaient |
| `PostgreSQL 53100 (disque plein)` | Le volume de la base est plein. La lecture continue, les écritures attendent dans les pages ouvertes | **Ne pas relancer PostgreSQL** : sans place, il ne redémarrerait plus, et la lecture s’arrêterait aussi. Agrandir le volume, ou libérer de la place ailleurs sur ce disque : anciennes images (`docker image ls canevif`), archives déjà sorties du volume des sauvegardes, anciennes bases `canevif_avant_…` (`dropdb`, tant que PostgreSQL répond). Ne supprimer aucun fichier du dossier de PostgreSQL. La place rendue, tout reprend sans perte. Les personnes lisent « Le serveur n’a plus de place » |

### Surveiller la place de la base

`/api/ready` reste à 200 quand le disque de la base est plein : la sonde ne fait que lire, pour ne pas retirer du service un Canevif qui montre encore les tableaux. **L’alerte vient donc de l’espace disque, pas de la sonde.** Prévenir à 80 % du volume, agir à 90 %, et guetter `PostgreSQL 53100 (disque plein)` dans le journal.

Ce qui grandit surtout est `board_operations`, le journal des modifications : environ 700 octets par modification, soit 0,7 Go par million (mesuré le 27 décembre 2026 sur le code `7ae1d12c`). Rien ne le purge aujourd’hui : annuler, l’historique, les versions et la reprise d’un envoi le lisent. **Ne rien y effacer à la main.** Pour suivre sa taille :

```sql
SELECT pg_size_pretty(pg_total_relation_size('board_operations'));
```

### Connexion d’organisation refusée

L’écran dit seulement que la connexion n’a pas pu être confirmée, et donne six signes à transmettre. Le journal donne la cause, sans nom, adresse ni jeton : `Canevif sign-in, <étape>: <code> (<six signes>)`. Chercher ces six signes mène à la bonne ligne. Une connexion expirée, annulée ou reprise deux fois n’a ni ligne ni code. **Fournisseur injoignable ou mal réglé** : l’étape est alors `provider discovery`, et ni l’écran ni la ligne n’ont de signes ; chercher la ligne à l’heure de l’essai. L’étape est `provider discovery` (lecture de la configuration du fournisseur), `login`, `link`, `verify` ou `assure`.

| Code | Cause probable |
|---|---|
| `invalid_client`, `unauthorized_client`, `OAUTH_WWW_AUTHENTICATE_CHALLENGE` | Identifiant ou secret du client faux ou expiré |
| `access_denied` | La personne a annulé, ou le fournisseur ne l’autorise pas pour cette application |
| `invalid_grant` | Adresse de retour différente de celle enregistrée, ou code déjà utilisé |
| `ENOTFOUND`, `ECONNREFUSED`, `UND_ERR_CONNECT_TIMEOUT` | Canevif ne joint pas le fournisseur : nom, réseau ou proxy |
| `DEPTH_ZERO_SELF_SIGNED_CERT`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` | L’autorité de certification du fournisseur manque, ou le fournisseur n’envoie pas son certificat intermédiaire |
| `CERT_HAS_EXPIRED` | Le certificat du fournisseur est expiré : à renouveler chez lui |
| `oidc_issuer_or_pkce`, `OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED` | L’émetteur annoncé diffère de `CANEVIF_OIDC_ISSUER`, barre finale comprise, ou PKCE `S256` manque |
| `oidc_endpoint_elsewhere` | Un point d’accès du fournisseur n’est pas sur l’origine de l’émetteur |
| `OAUTH_JWT_TIMESTAMP_CHECK_FAILED` | L’horloge du serveur ou du fournisseur est fausse |
| `oidc_account_not_linked` | En mode manuel, aucun compte Canevif n’est associé à cette identité |
| `oidc_link_reserved` | Compte déjà membre d’un espace à SSO obligatoire, sans identité associée : le fournisseur n’a pas certifié l’adresse du compte. Une personne qui administre l’espace l’autorise depuis **Membres**, menu ⋮, **Autoriser son association** ; l’autorisation vaut un jour et sert une fois |
| `oidc_link_suspended` | Compte désactivé dans un espace à SSO obligatoire. Aucune autorisation n’y vaut : une personne qui administre l’espace le réactive d’abord |
| `oidc_link_refused` | Identité déjà associée à un autre compte, compte géré par l’annuaire, ou session finie entre-temps |
| `oidc_identity_or_time` | Une autre personne s’est identifiée, ou l’heure d’identification annoncée est trop ancienne ou absente |
| `oidc_token_invalid`, `oidc_answer_invalid`, `provider_error` | Réponse du fournisseur inattendue : lire son propre journal |

## Revenir à la version précédente

1. Sauvegarder la base et noter l’empreinte de l’image en service.
2. Arrêter Canevif, puis démarrer l’image précédente sur la même base. À plusieurs pods, rien ne s’arrête : [le retour se fait pod par pod](plusieurs-pods.md#mettre-à-jour).
3. **Si elle refuse de démarrer** parce qu’une étape de schéma lui est inconnue, reprendre la version récente, ou [restaurer la sauvegarde](postgresql.md#sauvegarder-et-restaurer) faite avant la mise à jour. Ce qui a été écrit depuis se perd alors : le dire aux personnes avant.
4. Vérifier un tableau, les droits et une écriture avant de rouvrir l’accès.

Une version d’avant PostgreSQL ne lit pas cette base : elle ne retrouve que son ancien fichier SQLite, tel qu’il était.

## Connexion d’organisation OpenID Connect

Le [guide du SSO pour Docker et OpenShift](sso-installation.md) décrit le montage du secret, le raccordement au fournisseur et la vérification des droits. Le chemin absolu `CANEVIF_OIDC_CLIENT_SECRET_FILE` peut remplacer `CANEVIF_OIDC_CLIENT_SECRET`. Un seul mode de fourniture du secret est admis.

La connexion d’organisation s’active avec `CANEVIF_SECURE_COOKIES=1`, `CANEVIF_PUBLIC_ORIGIN`, `CANEVIF_OIDC_ISSUER`, `CANEVIF_OIDC_CLIENT_ID` et `CANEVIF_OIDC_CLIENT_SECRET`. L’origine publique est une URL HTTPS limitée à l’origine, avec son port si nécessaire. Le fournisseur enregistre l’URL de retour exacte `<origine>/api/auth/oidc/callback`. L’émetteur configuré est son identifiant HTTPS, tel qu’il figure dans son document de découverte. Conserver le secret de client dans le coffre de l’installation. Le proxy préserve l’hôte public et masque la chaîne de requête de la route de retour dans ses journaux.

Le fournisseur doit annoncer PKCE `S256`, signer les jetons d’identité en `RS256`, accepter `client_secret_basic` et servir les points d’autorisation, de jeton et de clés sur l’origine HTTPS de l’émetteur. L’association exige une réauthentification du fournisseur avec `max_age=0` et un `auth_time` vérifiable. Le compte local confirme aussi son mot de passe. Les accès aux tableaux dépendent des rôles Canevif. Le fournisseur est configuré pour l’installation. Le parcours temporaire de cinq minutes se termine sur l’instance qui l’a ouvert. [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation) · [Découverte OIDC](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderConfigurationValidation) · [Sécurité OAuth](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1)

Pour désactiver la connexion OIDC facultative, retirer toutes les variables `CANEVIF_OIDC_*`, puis redémarrer. Les comptes locaux conservent leur mode de connexion et leurs rôles. Les associations restent dans la base sauvegardée et peuvent servir à nouveau avec le même émetteur. Le cycle de vie des comptes et la révocation centralisée font partie de la qualification du fournisseur sur l’installation partagée.

### Démarrage avec une politique SSO obligatoire déjà préparée

Le serveur refuse par défaut une base qui contient une politique active. `CANEVIF_ORGANIZATION_SSO_RUNTIME=1` ouvre uniquement une base existante avec un registre v1 valide et au moins une politique active. L’origine publique HTTPS canonique, l’émetteur exact et l’identifiant du client OIDC doivent correspondre à chaque politique active. Chaque organisation concernée doit avoir un seul propriétaire courant, avec un compte actif et une association OIDC valide pour cet émetteur ; sinon elle reste fermée, voir ci-dessous. Une session fraîche du propriétaire est requise pour accéder aux données protégées. Son expiration n’empêche pas le redémarrage et impose une nouvelle vérification à l’ouverture du tableau.

Préparer un registre et ses associations sur une copie sauvegardée, hors ligne, avec tous les processus et accès d’écriture arrêtés. Sur OpenShift, attendre la fin du dernier Pod après mise à zéro du Deployment et conserver une seule instance à la reprise. Le registre est fixe pendant l’exploitation de cette version. Maintenir le volume inaccessible aux autres écrivains. Le bilan d’administration reste en mode aperçu. La préparation crée un fichier candidat indépendant. Le script est livré dans les sources et dans l’image Linux.

Avant la bascule, vérifier sur le paquet et la copie cibles que le propriétaire peut réellement obtenir une preuve fraîche auprès du fournisseur. Vérifier également le refus d’un accès protégé par mot de passe seul, la reprise après expiration et la santé du proxy. Le contrôle de démarrage vérifie les associations en base et le profil déclaré. La sonde de santé n’effectue pas d’échange OIDC. Tester l’accès TLS au fournisseur et au retour public, le secret, le sujet du compte ou le `sub` pairwise et la configuration du client. Laisser le secret dans le coffre et exclure les paramètres de retour OIDC des journaux. Avant une première mise en service, qualifier les limites d’expiration WebSocket et l’effacement des données locales avec les configurations retenues. Les contenus déjà récupérés par un poste avant le basculement restent soumis à sa politique de conservation.

En cas d’erreur de démarrage, `organization_sso_active_registry_required` indique l’absence d’un registre actif, `organization_sso_runtime_config_invalid` une configuration SSO insuffisante ou invalide, `organization_sso_runtime_profile_mismatch` un profil différent et `organization_sso_runtime_owner_unavailable` des tables de propriétaires ou d’identités illisibles. Une origine ou une configuration OIDC incomplète peut également produire un diagnostic de configuration avant ces contrôles. Le rapport de compatibilité du paquet et le démarrage doivent réussir sur la copie avant toute réouverture des écritures. Une version antérieure à ce mode refuse une base active même si son précontrôle sait lire le registre v1. Le contrôle opérateur doit empêcher tout paquet antérieur incompatible d’accéder au volume actif. Utiliser un paquet de retour déjà qualifié pour la même politique ou la sauvegarde précédant la politique sous le contrôle de l’exploitation. Supprimer une ligne de politique peut rétablir les conditions d’un ancien jeton. Garder les marqueurs et la preuve de retour arrêtée avec le paquet.

#### Un espace fermé au démarrage

Un propriétaire suspendu par l’annuaire n’arrête pas l’installation. Le serveur démarre, sert les autres espaces et garde le sien fermé à tous ses membres, administrateurs compris, même avec une preuve d’identité fraîche. Il écrit une ligne par espace fermé dans son journal d’erreurs, avec l’identifiant de l’espace et jamais son nom :

| Code | Cause | Pour rouvrir |
|---|---|---|
| `organization_sso_owner_suspended` | L’annuaire a suspendu le propriétaire | Le réactiver dans l’annuaire. S’il est parti pour de bon, [confier l’espace à un membre](administration-avancee.md#remplacer-un-propriétaire-parti-pour-de-bon) |
| `organization_sso_owner_unlinked` | Son compte n’a pas d’association avec l’émetteur | Rétablir l’association sur une copie, puis la qualifier |
| `organization_sso_owner_missing` | L’espace n’a pas de propriétaire | Restaurer une sauvegarde saine |

L’espace rouvre sans redémarrage dès que la cause a disparu. Surveiller ces codes après chaque relance : la sonde de santé reste verte. Une suspension prononcée pendant que le serveur tourne ne ferme pas l’espace tout de suite ; elle le ferme à la relance suivante. Une image antérieure à cette règle refuse encore de démarrer dans ce cas.

### Préparer le registre

La politique s’écrit dans la base, Canevif arrêté et base sauvegardée, après un essai à blanc : [commandes et refus possibles](sso-installation.md#6-rendre-le-sso-obligatoire-pour-une-organisation). L’outil vérifie le profil déclaré et le propriétaire actuel ; il ne contacte pas le fournisseur. Éprouver ensuite l’accès réel chez le fournisseur et le refus par mot de passe seul, sur une installation isolée.

### Vérification HTTPS locale

La vérification HTTPS locale peut être répétée sur Windows avec un certificat éphémère. La confiance Node est limitée au processus de test. Le navigateur utilise un contexte isolé, avec les deux origines maintenues sur la boucle locale.

```powershell
$fixtureCertificates = Join-Path ([IO.Path]::GetTempPath()) ('canevif-oidc-' + (New-Guid).ToString('N'))
pwsh -NoProfile -NonInteractive -File tests/support/new-oidc-test-cert.ps1 -Directory $fixtureCertificates
$env:CANEVIF_OIDC_BROWSER_CERTS = $fixtureCertificates
$env:NODE_EXTRA_CA_CERTS = Join-Path $fixtureCertificates 'ca.pem'
$env:CANEVIF_ALL_BROWSERS = '1'
pnpm build
pnpm test:e2e tests/browser/identity-tls.spec.mjs
```

## Annuaire de comptes SCIM Users

L’interface d’annuaire est désactivée par défaut. L’activer derrière l’origine HTTPS canonique avec `CANEVIF_SECURE_COOKIES=1`, `CANEVIF_SCIM_DIRECTORY_ID` et l’identifiant d’une organisation existante dans `CANEVIF_SCIM_ORGANIZATION_ID`. L’identifiant d’annuaire est un UUID stable pendant les rotations. L’adresse de base est `<origine>/scim/v2`.

Générer un jeton aléatoire de 32 octets encodé en base64url et le conserver dans le coffre de l’annuaire. Configurer `CANEVIF_SCIM_TOKEN_SHA256` avec l’empreinte SHA-256 hexadécimale de la chaîne présentée et `CANEVIF_SCIM_TOKEN_EXPIRES_AT` avec son échéance RFC 3339 en UTC. Le client envoie la chaîne dans `Authorization: Bearer`. Le serveur refuse un jeton expiré. Pour une rotation, remplacer l’empreinte et l’expiration et redémarrer avec le même identifiant d’annuaire.

L’annuaire crée des comptes dédiés avec le rôle de membre. Une adresse déjà utilisée entraîne un refus. Pour autoriser leur connexion, configurer l’émetteur et le client OIDC décrits ci-dessus, puis `CANEVIF_SCIM_BIND_OIDC_SUBJECT=1`. Dans ce mode, la création associe l’`externalId` exact au `sub` du jeton vérifié pour cet émetteur. Qualifier cette correspondance sur le fournisseur retenu et sur un compte de test avant tout import réel. L’annuaire prend en charge la découverte, la création, la lecture et la mise à jour du nom affiché et de l’état `active` des utilisateurs. [Schéma SCIM](https://www.rfc-editor.org/rfc/rfc7643.html) · [Protocole SCIM](https://www.rfc-editor.org/rfc/rfc7644.html)

Le nombre de comptes n’a pas de plafond ; celui d’un espace reste de 200 membres. Par défaut, chaque compte créé entre dans l’espace de `CANEVIF_SCIM_ORGANIZATION_ID` tant qu’il y reste une place, puis les suivants sont créés sans espace. Au-delà de 200 comptes, régler `CANEVIF_SCIM_ENROLL_MEMBERS=0` avant le premier import : aucun compte n’entre alors d’office, et l’espace garde ses places pour les personnes invitées. Un compte sans espace se connecte, crée ses tableaux et reçoit ceux qu’on partage avec lui. Il entre dans un espace par l’invitation habituelle ; les accès de ses groupes s’appliquent à ce moment-là, pas avant. Un paquet antérieur ignore ce réglage et refuse de nouveau les comptes au-delà de 200.

**Comptes nés avant l’import.** Une personne déjà connectée en SSO possède un compte que l’annuaire ne crée pas une seconde fois : il répond 409 et ne peut donc pas la suspendre. Avec `CANEVIF_SCIM_BIND_OIDC_SUBJECT=1`, l’exploitant décide du rattachement, sur le serveur et avec la configuration de l’installation :

```bash
# Sur un cluster : oc exec -it deployment/canevif -- node …
docker compose exec canevif node server/manage-accounts.mjs directory                            # liste, sans rien changer
docker compose exec canevif node server/manage-accounts.mjs directory --attach-all               # tous, sauf ceux qui gardent un mot de passe local
docker compose exec canevif node server/manage-accounts.mjs directory --attach <identifiant>     # un compte désigné, option répétable
```

Le compte est reconnu par l’identité qu’un jeton SSO vérifié lui a liée, jamais par son adresse. Sauvegarder la base et lire la liste d’abord. Le rattachement ne donne aucun droit et ne fait entrer dans aucun espace. Le nom et l’état du compte dépendent ensuite de l’annuaire, son mot de passe local ne sert plus, et aucune commande ne le détache. **Ne pas rattacher le compte de secours** ; un compte marqué « propriétaire d’un espace » reste hors de `--attach-all` et se désigne un par un : si l’annuaire le suspend, l’espace n’a plus de propriétaire actif, et l’installation refuse de redémarrer si le SSO y est obligatoire. Le journal d’annuaire inscrit un rattachement comme une création de compte : noter la date de la commande. L’annuaire retrouve ces comptes par `externalId`, égal au `sub` du fournisseur ; relancer ensuite sa synchronisation. Un compte à mot de passe jamais lié au SSO n’apparaît pas dans la liste : la personne associe d’abord son identité, ou l’exploitant remplace son mot de passe sans le transmettre, ce qui ferme l’accès.

La suspension ferme les sessions et les liens visiteurs émis par le compte. Elle invalide les modifications mises en file. Les tableaux et leurs propriétaires restent conservés. La réactivation permet une nouvelle connexion et crée de nouveaux périmètres d’écriture. Le journal d’annuaire conserve les 10 000 derniers événements d’identité de service par annuaire. La base refuse une insertion de session pour un compte suspendu. Le paquet de secours doit comprendre la suspension et le cycle des brouillons. Retirer la configuration d’annuaire désactive son API tout en conservant les comptes gérés et leur état.

**Ce que gardent les journaux.** Le journal d’un espace garde une réserve de 10 000 actions pour chaque sorte de geste, dont : cessions de l’espace, retraits de membres, nominations et désactivations, autres gestes d’administration, partage des tableaux, classification des tableaux, contenus. Répéter une action ne chasse donc que celles de sa réserve. Depuis la 1.0.7, « Restriction levée sur un tableau » (`board.restriction.lifted`) a la sienne : une ligne chaque fois qu’un niveau qui réservait la copie, fermait l’IA ou refusait les visiteurs est remplacé par un niveau qui le permet. La ligne d’un départ (`board.moved_out`) rappelle la dernière. Une restriction levée dans le catalogue lui-même ne laisse que « Catalogue de classification publié » : aucune ligne par tableau. Une version 1.0.6 affiche ces types sans libellé et n’écrit aucune levée : pendant une mise à jour pod par pod, celles faites sur un pod resté en 1.0.6 manquent. Le journal de l’annuaire garde 10 000 suspensions et réactivations d’un côté, 10 000 créations et changements de nom de l’autre ; celui des groupes sépare de même créations et suppressions des mises à jour. L’effacement va par paquets de 100. La lecture par programme (`/audit/changes`) répond 409 `audit_checkpoint_changed` dès qu’une réserve a perdu une action depuis le repère : reprendre alors un export CSV et une nouvelle fenêtre. **Retour arrière** : un paquet antérieur ramène chaque journal à 10 000 actions, toutes réserves confondues, à sa première écriture. Exporter le CSV avant.

La même configuration active les groupes directs. `/scim/v2/Groups` accepte jusqu’à 2 000 groupes et 2 000 membres par groupe, avec un corps de 512 Kio au plus. Une page de groupes qui contient leurs membres en rend dix au plus ; suivre `startIndex`. Un groupe « Tout le personnel » qui dépasse ce plafond est refusé : ne pas l’envoyer, les comptes n’en dépendent pas. La recherche d’égalité porte sur `displayName` ou `externalId`. Les réponses peuvent exclure `members`. Le propriétaire retrouve les noms, effectifs et dates depuis **Groupes d’annuaire** dans son espace de travail.

Un propriétaire de tableau qui possède aussi son organisation peut attribuer un rôle à un groupe de l’annuaire actif. Un tableau accepte 20 groupes et un groupe peut être associé à 16 tableaux. Les effectifs affichés portent sur l’annuaire. L’accès effectif est réservé aux membres actuels de l’organisation. Désactiver ou remplacer l’annuaire conserve les attributions existantes. Pour les retirer, le propriétaire du tableau ouvre **Accès par groupe** et confirme chaque retrait. Un changement SCIM projette les rôles et la validité des brouillons dans la transaction.

Dès la première attribution par groupe, choisir pour le retour arrière un paquet qui sait la recalculer lors d’une mutation SCIM. Le précontrôle d’un paquet antérieur exige que `board_group_grants` soit vide après le retrait des attributions par l’interface et la vérification des accès résultants. Une autre voie consiste à restaurer une sauvegarde qui précède l’activation, en comptant les écritures à reprendre depuis ce point. Garder une sauvegarde des octets actuels avant de remplacer une instance.

Le propriétaire de l’organisation peut attribuer jusqu’à 20 groupes à un espace privé, sous **Accès à l’espace par groupe**. Avant de revenir à un paquet qui comprend les groupes de tableau mais précède ceux d’espace, retirer les attributions d’espace avec le paquet actuel. Vérifier les accès effectifs sur les tableaux concernés et contrôler que `SELECT count(*) FROM space_group_grants` donne zéro avant de démarrer le paquet antérieur. Le banc sur une base isolée a conservé une modification acquittée, les droits directs et les droits par groupe de tableau après le retrait. 

## IA

Absente sans réglage. Branchement, vérification, limites et coupure : [Brancher une IA](ia-installation.md). En cas de panne, lancer `node server/ai/check.mjs` dans le conteneur ; les tableaux ne dépendent pas de l’IA.

## Tableaux de cellules à relire après la mise à jour

Les choix de colonnes, les vues et les mots mis en forme sont arrivés avec la 1.0.6. Une installation qui recevait des visiteurs autorisés à modifier avant cette version peut vérifier que rien de tel ne vient de l’un d’eux. La commande lit seulement :

```bash
docker compose exec canevif node server/review-tables.mjs
kubectl exec deploy/canevif -c canevif -- node server/review-tables.mjs
```

Une ligne par tableau de cellules : tableau, objet, date, « inchangé » ou « modifié depuis », et « avec un lien » s’il y en a un. Aucun nom ni contenu. Zéro ligne : rien à faire. Sinon, demander au propriétaire d’ouvrir le tableau à l’adresse `/?board=<tableau>` et de regarder ses tableaux de cellules : les mots en lien, les choix, les vues et leurs filtres. Un lien se retire dans la cellule ouverte : choisir le mot, « Ajouter un lien », puis « Retirer le lien » ; une vue se supprime depuis son menu. Ne pas ouvrir l’adresse d’un lien pour la vérifier : elle s’affiche avant de s’ouvrir.

À plusieurs pods, la 1.0.5 a pu servir un moment après l’étape de la base : ajouter `--jusqu-a` et l’heure où le dernier pod ancien s’est arrêté, par exemple `--jusqu-a 2026-12-29T18:00:00Z`.

Ne se trouvent pas ainsi : une copie du tableau, une version enregistrée, et ce qui a été écrit après un retour à la 1.0.5.

## Classification des tableaux

Le propriétaire d’organisation prépare et publie le catalogue depuis **Classification des tableaux**. Après activation, choisir un paquet de secours compatible avec les versions du catalogue, les niveaux des tableaux et l’export d’audit étendu. Un paquet précédent peut ouvrir les tableaux sans afficher les niveaux et créer des tableaux sans leur appliquer le défaut. Après la reprise, contrôler la publication, les droits des membres, le statut non publié d’un brouillon et le CSV avec les motifs avant de rouvrir les écritures. Le paramètre `details=classification` active les cinq colonnes supplémentaires de l’export.

Après le premier réglage propre à un espace, le paquet de secours doit comprendre `space_classification_defaults`. Si un paquet plus ancien a retiré un niveau encore choisi comme défaut d’espace, le paquet courant refuse la création dans cet espace tant que le réglage est orphelin. Le propriétaire choisit un niveau publié ou rétablit l’héritage depuis l’espace. Le changement est audité et autorise la reprise des créations et des publications.

Une fois une restriction de réplication publiée, utiliser un paquet de secours qui vérifie cette politique sur les lectures HTTP de fichiers. Un paquet antérieur ignore le réglage stocké et ses droits de téléchargement suivent le partage du tableau. Avant la réouverture des écritures, vérifier sur la version de secours le téléchargement par le propriétaire, le refus d’un autre membre et le transfert des droits lors d’un changement de propriétaire.

La planification se règle sous **Détection des informations**, puis **Analyses planifiées**. Une activation rend les tableaux actifs disponibles pour le premier passage. Après un résultat, le tableau redevient éligible après 45 minutes. Une modification des règles ou une publication du catalogue rouvre l’échéance. Une instance traite au plus une tâche de fond à la fois dans le budget commun de trois analyses. La base conserve le dernier résultat, son instantané et le bail de travail. Lors d’un arrêt, le worker se ferme et un bail inachevé devient réutilisable à son échéance. La désactivation et l’archivage retirent leurs travaux et résultats.

En cas de retard, contrôler l’âge de l’échéance disponible la plus ancienne dans `board_discovery_jobs`, puis vérifier les erreurs de planification et la durée des analyses. Vérifier la capacité avant de promettre une cadence horaire pour plusieurs organisations. Lors d’un retour à un paquet qui précède la planification, désactiver d’abord cette fonction avec le paquet courant. Une réactivation après mise à niveau reconstruit les échéances à partir des tableaux actifs. Le niveau appliqué reste géré par la classification des tableaux.

Après un retour autorisé, rétablir la version qui comprend la classification automatique avec les écritures fermées. Procéder à une nouvelle publication après revue si l’organisation réactive cette politique. Les anciennes dérogations sont alors rattachées à la génération de politique précédente. Contrôler les fichiers et les exports sur un compte propriétaire et un compte éditeur avant de rouvrir l’accès.

## Appels du tableau

Laisser `CANEVIF_BOARD_CALLS` absent pour désactiver les appels. La valeur `1` autorise une vérification en boucle locale avec `localhost`, `127.0.0.1` ou `[::1]`. Une origine publique utilise l’entrée canonique `CANEVIF_PUBLIC_ORIGIN` en HTTPS et `CANEVIF_SECURE_COOKIES=1`. Le document de visite bloque le micro, la caméra et la capture d’écran. Le proxy relaie l’en-tête `Permissions-Policy` et l’origine du WebSocket. Après un changement de configuration, ouvrir à nouveau le tableau dans le navigateur.

`CANEVIF_BOARD_RECORDING=1` active la capture d’écran locale indépendamment des appels. Utiliser les mêmes conditions de boucle locale ou d’origine HTTPS canonique. Le proxy préserve `Permissions-Policy` et la directive `media-src` de Canevif pour l’aperçu. Les captures restent dans la mémoire du navigateur jusqu’au téléchargement ou à l’ajout volontaire au tableau. Les vidéos ajoutées suivent la sauvegarde ordinaire des pièces jointes et restent lisibles par les membres lorsque la capture est désactivée.

**Relais d’appels de groupe : ne pas l’ouvrir à Internet en l’état.** Cette option, éteinte par défaut, ajoute LiveKit, qui a des failles hautes sans version entièrement corrigée ([liste et exposition](../security/controls.md#relais-dappels--failles-de-livekit)). La garder sur un réseau interne de confiance.

Chaque tableau accueille un appel de quatre comptes au plus. Un processus peut accueillir 32 appels. Le propriétaire ou l’éditeur qui a ouvert l’appel doit rester connecté avec un droit d’édition. Le redémarrage termine les appels. En connexion directe, les adresses de connexion peuvent être visibles des autres participants. [WebRTC](https://www.w3.org/TR/webrtc/) · [Capture d’écran](https://www.w3.org/TR/screen-capture/)

Pour relayer les pistes entre réseaux, fournir jusqu’à quatre URL TURN séparées par des virgules dans `CANEVIF_CALL_TURN_URLS`, et une valeur secrète aléatoire de 32 à 128 caractères compatibles Base64URL dans `CANEVIF_CALL_TURN_SECRET`. Renseigner la même valeur dans le coffre de Canevif et dans la configuration `static-auth-secret` du relais coturn en mode `use-auth-secret`. Les navigateurs reçoivent des identifiants propres à chaque participant, renouvelés pendant l’appel pour les nouvelles liaisons et valides au plus quinze minutes. La durée tient compte de l’expiration de la session ou de la preuve SSO. Après un retrait de droits, une autorisation déjà délivrée au relais peut rester valide jusqu’à son échéance. En cas de changement de réseau, rejoindre de nouveau l’appel pour recréer la liaison média. Vérifier l’horloge, les certificats, les limites d’allocation et les réseaux de destination autorisés sur le relais. Qualifier une paire de candidats relayés et le débit depuis les réseaux participants avant ouverture. [Authentification TURN de coturn](https://github.com/coturn/coturn/blob/master/man/man1/turnserver.1)

## Transcription des vidéos jointes

Configurer `CANEVIF_TRANSCRIPTION_CONFIG` avec le chemin absolu d’un manifeste JSON local. Le manifeste contient les trois entrées `ffmpeg`, `whisper` et `model`. Pour chacune, `path` est relatif au dossier du manifeste et `sha256` contient les 64 chiffres hexadécimaux de son empreinte. L’instance vérifie les trois empreintes au démarrage. Elle accepte une origine HTTPS canonique avec cookies sécurisés ou une vérification en boucle locale. [FFmpeg](https://ffmpeg.org/download.html) · [Whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases) · [Poids du modèle](https://huggingface.co/ggerganov/whisper.cpp)

Installer les exécutables, leurs bibliothèques et le modèle dans un dossier en lecture seule pour le compte de service. Employer le dossier temporaire privé de l’instance sur son volume protégé et limiter les processus de traitement au réseau local requis par l’instance. Les fichiers temporaires sont retirés à la fin normale, à l’annulation ou au dépassement du délai. Après un arrêt brutal, vérifier les dossiers temporaires `canevif-transcript-*` appartenant à l’instance. L’instance traite une demande à la fois, avec un délai de calcul de 100 secondes. Configurer le proxy et les délais de lecture en conséquence pour la demande autorisée.

## Mise à niveau des activités

Le premier démarrage Matrice et Quiz met à niveau les tables d’activités en une transaction. Sauvegarder la base au préalable avec la procédure habituelle. Pour une base qui contient ces formats, choisir un binaire de secours qui interprète leurs résultats et leurs contrôles. Une restauration de l’archive antérieure reprend l’état de la sauvegarde et les écritures suivantes suivent la procédure de reprise.

Le build Sondages reconstruit le groupe de tables d’activité en gardant les clés étrangères actives. La migration conserve les bulletins, les invitations et leurs sessions. Après enregistrement du premier sondage, utiliser un paquet de secours compatible avec ce format ou une sauvegarde antérieure avec sa procédure de reprise. 

## Invitations d’activité sans compte

Activer `CANEVIF_ACTIVITY_AUDIENCE=1` sur une instance équipée d’une origine canonique HTTPS et de `CANEVIF_SECURE_COOKIES=1`. Dans un tableau personnel, le propriétaire ouvre une activité puis **Participation sans compte**. Le code de 10 caractères, le lien et le QR apparaissent à la création. La durée est comprise entre 5 et 60 minutes. Une invitation donne accès à une seule activité. Après clôture, les personnes déjà admises peuvent consulter les résultats jusqu’à échéance ou retrait. Retirer l’invitation ferme les sessions et conserve les réponses acquittées dans le décompte.

Pour un essai avec des données inventées, `CANEVIF_AUDIENCE_QUIZ_RANKING=1` active la liaison d’une invitation à un classement de quiz multi-manches. Le réglage est désactivé par défaut et dépend de l’audience HTTPS. Le propriétaire qui anime ouvre **Participation sans compte** dans le panneau du quiz pour créer l’invitation ou la faire avancer à la manche suivante. Il lie l’invitation pendant une manche ouverte et confirme le classement invité séparément au cadre final. Les manches à bonus exigent une preuve de points de chaque bulletin éligible à sa dernière version. Après un retour d’image, un refus `activity_audience_ranking_bonus_proof_missing` maintient le classement invité privé. Les résultats ordinaires et le classement membre suivent leurs propres gardes. [Vérification du classement invité](../../specs/008-classement-quiz-invite/quickstart.md)

Après restauration d’une sauvegarde antérieure à un retrait, conserver ce classement désactivé tant que l’invitation restaurée pourrait rouvrir l’accès. Avant de le réactiver, vérifier l’expiration effective ou appliquer les retraits intervenus depuis la sauvegarde à partir de la preuve d’exploitation. L’autorisation d’ouvrir la fonction à des audiences réelles et la qualification des images de retour suivent les validations de la spécification. [Décisions à valider](../../specs/008-classement-quiz-invite/spec.md#décisions-à-faire-approuver-avant-louverture-à-de-vraies-audiences)

Sauvegarder avant d’activer le classement invité sur une image qui groupe les preuves de bonus. Un retour à `1c84572` laisse les classements figés consultables tant que l’invitation reste valide. Pour publier un brouillon qui contient déjà des preuves groupées, reprendre sur une image capable de les lire. Si le binaire précédent a accepté un bulletin avec une preuve manquante ou périmée, une nouvelle correction doit respecter les droits et l’échéance de la manche pour produire une preuve valide. Après l’échéance, le classement invité reste privé.

Avant un retour à une version antérieure aux invitations sans compte, clore avec le binaire actuel les activités ouvertes qui ont reçu des réponses invitées. Retirer ensuite leurs invitations et vérifier que `board_activity_audiences` ne contient plus d’accès actif. La base refuse une clôture qui omettrait les bulletins invités. Le binaire de secours doit savoir lire les formats d’activité employés. Sauvegarder avant le retour et vérifier le décompte restitué.

## Service partagé sur Docker ou OpenShift

L’image de production installe les dépendances verrouillées et compile l’interface dans une étape distincte. Le conteneur écoute sur le port 4173 avec un UID non privilégié. PostgreSQL garde les données dans son propre volume. Le volume monté sur `/var/lib/canevif` ne contient que la clé des liens visiteurs. Le groupe du volume doit conserver l’accès en écriture après un changement d’UID. [Images et UID OpenShift](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html-single/images/images#images-create-guide-openshift_create-images)

Pour un accès partagé, terminer TLS sur le proxy ou la Route OpenShift. Configurer `CANEVIF_PUBLIC_ORIGIN` avec l’origine HTTPS canonique et `CANEVIF_SECURE_COOKIES=1`. Les requêtes du proxy, les WebSockets et les sondes de disponibilité préservent le `Host` canonique. La configuration Docker Compose de vérification locale publie le port uniquement sur la boucle locale. [Kubernetes et OpenShift](../../kubernetes/README.md)

**Sans proxy, Canevif peut servir le HTTPS lui-même.** C’est éteint par défaut, et prévu pour une petite installation, comme celle de Windows.

| Réglage | Effet |
|---|---|
| `CANEVIF_HTTPS=1` | HTTPS sur le port habituel, TLS 1.2 au moins. Demande `CANEVIF_PUBLIC_ORIGIN` et `CANEVIF_SECURE_COOKIES=1` |
| `CANEVIF_HTTPS_CERT_FILE` et `CANEVIF_HTTPS_KEY_FILE` | Votre certificat, avec sa chaîne, et sa clé sans mot de passe, au format PEM. Ils vont ensemble |
| `CANEVIF_HSTS_SECONDS` | Durée pendant laquelle un navigateur refuse de revenir en clair à cette adresse : 2592000 (30 jours) au départ. Voir ci-dessous |

**Rester en HTTPS.** Dès que `CANEVIF_PUBLIC_ORIGIN` donne un nom public en https, derrière un relais aussi, Canevif demande au navigateur de ne plus ouvrir ce nom en clair (`Strict-Transport-Security`). Cette règle vaut pour **tous les ports du même nom** : un autre outil servi en `http://` sous ce nom ne s’ouvrirait plus. Canevif ne l’envoie donc jamais pour `localhost`, une adresse IP, un nom sans point ou un nom de réseau local (`.local`, `.lan`, `.home.arpa`, `.internal`…), ni avec le certificat qu’il fabrique.

Pour l’éteindre, régler `CANEVIF_HSTS_SECONDS=0` et redémarrer. Chaque navigateur oublie la règle à sa prochaine visite en HTTPS ; celui qui ne revient pas la garde jusqu’au bout de la durée reçue. Garder le certificat valable pendant ce temps. Sans cette règle, une première visite tapée en `http://` peut de nouveau partir en clair.

**Parts par personne.** `CANEVIF_ACCESS_GRANTS_PER_DAY` (1000, de 1 à 1600) limite les accès qu’une personne donne en un jour dans un espace. Un groupe compte pour un seul accès ; les membres reçus de l’annuaire et les imports Mural ne comptent pas. `CANEVIF_ACTIVITY_SEATS_PER_OWNER` (4000, de 1 à 20000) limite les places prises par les activités ouvertes d’un même propriétaire ; l’augmenter pour plus de deux salles pleines de 2 000 personnes à la fois. `CANEVIF_REGISTRATIONS_PER_NETWORK` (300, de 1 à 10000) limite les comptes créés avec un mot de passe depuis une même adresse en cinq minutes ; l’augmenter pour une administration ou une grande salle qui sort par une seule adresse.

- Sans certificat fourni, Canevif en fabrique un pour le nom de l’adresse publique. Il vaut un an environ et se renouvelle seul 30 jours avant sa fin ; le navigateur avertit alors de nouveau. Clé et certificat sont dans un seul fichier du volume, `https.pem`, que seul le compte de Canevif peut lire. Le supprimer en fait fabriquer un autre au démarrage.
- Un certificat fourni est relu dans les six heures après son remplacement. S’il ne convient pas, l’ancien continue et le journal le dit ; au démarrage, Canevif s’arrête. Dans ses 30 derniers jours, le journal donne sa date de fin.
- Un changement de l’adresse publique fabrique un nouveau certificat. Une copie du volume contient la clé : la protéger comme la base. La sauvegarde de la base, elle, ne contient pas le certificat ; perdu, il se refabrique.

Le serveur garde une connexion HTTP inactive 310 secondes. Le relais d’OpenShift garde les siennes 300 secondes, plus 5 secondes d’inspection : il ferme donc le premier, sans risquer de réutiliser une connexion que le serveur ferme au même instant et de répondre 502. Devant un autre relais, garder son délai d’inactivité sous 310 secondes. Un client dispose toujours de 60 secondes pour envoyer ses en-têtes. À l’arrêt, le serveur termine les requêtes en cours, puis ferme aussitôt les connexions restantes. [Délais du relais OpenShift](https://docs.okd.io/latest/networking/networking_operators/ingress-operator.html)

Déployer un seul Canevif par base : un second refuse de servir. Pour servir à plusieurs, et mettre à jour sans coupure, c’est un choix à préparer : [Plusieurs pods](plusieurs-pods.md). Qualifier les performances et le cycle sauvegarde, restauration et retour sur le stockage choisi avant l’ouverture du service partagé. [Sauvegarder et restaurer](postgresql.md#sauvegarder-et-restaurer)

Le workflow conteneur lance la construction Linux puis la vérification de l’image avec un UID arbitraire, un répertoire racine en lecture seule et un volume de test. La vérification couvre l’API, WebSocket, un redémarrage avec changement d’UID, la reprise après arrêt forcé et la restauration d’une sauvegarde sur un autre volume. L’admission SCC, la classe de stockage et la Route sont à vérifier sur le cluster cible. [Workflow Linux](../../.github/workflows/container.yml)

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

`CANEVIF_BOARD_NOTE_API=1` autorise le propriétaire d’un tableau personnel à créer des jetons d’écriture à durée limitée. Sur une installation partagée, ajouter l’option à l’environnement du conteneur avec l’origine HTTPS canonique et les cookies sécurisés. Sans origine publique, les routes de jetons s’utilisent uniquement sur l’interface de boucle locale. Appliquer le changement au prochain démarrage. La désactivation ferme les routes et les anciens jetons conservent leur échéance d’une heure. Si une sauvegarde restaurée pourrait contenir des jetons encore valides, attendre leur expiration ou les retirer avant de rouvrir l’API. [Contrat de création](api-lecture.md#création-de-notes-par-un-script)

## Rétention des archives d’organisation

Dans **Espaces de travail**, sélectionnez l’organisation puis ouvrez **Rétention et gel des archives**. La confirmation est explicite et le journal d’audit indique la pose ou la levée du gel. Après une modification concurrente, la liste est actualisée avant toute nouvelle confirmation.

Le propriétaire de l’organisation utilise une session active, l’en-tête `X-Canevif-Account` avec son identifiant et la preuve SSO courante si l’organisation en exige une.

| Requête | Résultat |
| --- | --- |
| `GET /api/organizations/{organisation}/retention?limit=20` | `boards` et `nextCursor`. Chaque archive donne son nom, sa date, son échéance de restauration standard à 90 jours et sa version pour modifier le gel. Un tableau restauré dont le gel reste actif figure aussi dans le résultat. `cursor` reprend la page suivante. |
| `PUT /api/organizations/{organisation}/retention/{tableau}` | Corps JSON `{"held":true,"expectedVersion":4}`. Renvoie `board` avec l’état et la version courants. Utiliser `held:false` pour lever un gel. Après `409`, relire le tableau avant de confirmer l’action. |

Le gel protège les pièces jointes et les versions déjà stockées, y compris les versions automatiques. Une suppression antérieure reste définitive. Les droits et l’échéance ordinaire de restauration s’appliquent toujours. La procédure conserve le gel après une restauration et journalise sa pose ou sa levée. L’appel de levée n’efface aucune donnée. La maintenance ordinaire peut ensuite reprendre pour les contenus qui dépassent leur échéance. Les quotas de versions et de fichiers continuent de compter les données conservées.

Pour revenir à un paquet précédent avec un gel actif, garder un volume sauvegardé et isolé. Les gardes de la base font échouer un ancien nettoyage qui toucherait une archive gelée. Le paquet compatible reprend les nettoyages en sautant les données protégées. [Parcours de référence des archives](https://help.miro.com/hc/en-us/articles/38445082353426-Manage-boards-in-the-Trash-view)

## Modèles de tableaux

Les modèles publiés sont dans la même base que les tableaux, à l’état `archived = 4`, sous `template:user:<compte>:…` ou `template:space:<espace>:…`. La sauvegarde ordinaire les contient. Un paquet précédent les ignore et les laisse intacts. Les modèles livrés sont des fichiers de `server/templates` : un fichier invalide empêche le serveur de démarrer, avec son nom dans le message. Pour voir ceux d’un espace, sur une sauvegarde ouverte en lecture seule :

```sql
SELECT id, name, owner_id AS auteur, created_at FROM boards WHERE archived = 4 AND id LIKE 'template:space:<espace>:%' ORDER BY created_at;
```

## Bibliothèque de contenu

Chaque compte garde ses contenus dans la même base que les tableaux, à l’état `archived = 3`. La sauvegarde ordinaire les contient. Un paquet précédent les ignore et les laisse intacts.

Un contenu copié depuis une organisation reste au compte qui l’a gardé, même après son départ, et la rétention de l’organisation ne l’atteint pas. Pour savoir quelles copies existent, sur une sauvegarde ouverte en lecture seule :

```sql
SELECT b.id AS contenu, b.owner_id AS compte, b.created_at AS date, a.payload::jsonb ->> 'boardId' AS tableau
FROM boards b JOIN board_objects a ON a.board_id = b.id AND a.id = 'about'
WHERE b.archived = 3 AND a.payload::jsonb ->> 'organizationId' = '<organisation>'
ORDER BY b.created_at;
```

Les effacer demande l’accord de la personne responsable des données et une sauvegarde vérifiée. Service arrêté, dans une transaction et dans cet ordre, pour chaque contenu trouvé :

```sql
DELETE FROM board_objects WHERE board_id = '<contenu>';
DELETE FROM boards WHERE id = '<contenu>' AND archived = 3;
```

Un contenu déjà posé dans un tableau est devenu un contenu de ce tableau : ces requêtes ne le retirent pas.
