# Lot 80 · Faire disparaître l’ancien nom

**But.** Tâche T95, onzième préversion. Demande du propriétaire, 25 décembre 2026 : « Quand l’application a été initialisée, elle a été initialisée avec le nom monapp et le nom canevif est venu après. Or, il reste encore des traces de monapp. Je vois ça par exemple dans les pods là, qui sont lancés. Il faut vraiment faire disparaître complètement cet ancien nom. »

**État.** Livré sur la branche, pour la onzième préversion : renommage, coutures, passage et retour des installations, scripts Windows. Passe complète verte et onzième préversion contrôlée le 25 décembre 2026 ([lot 04](04-preversion.md)). Un échec du passage pouvait perdre des écritures sans le dire : corrigé après elle, au [lot 83](83-passage-sans-perte.md).

## Ce que l’inventaire a montré

5 866 occurrences dans 1 151 fichiers et 7 noms de fichiers, au commit `16dc0d47`. Le relevé se refait en une seconde : `node scripts/renommage/renommer.mjs`.

| Constat | Conséquence |
|---|---|
| La base, ses rôles et leurs droits s’appellent déjà `canevif`, `canevif_proprietaire`, `canevif_sauvegarde` | Rien à renommer dans PostgreSQL : ni rôle, ni droit, ni mot de passe |
| Avec Docker et Windows, le volume de la base s’appelle `postgres-data` | Il ne bouge pas. Seuls deux petits volumes se copient : `monapp-data` et `monapp-cles` |
| Avec Kubernetes, trois volumes portent l’ancien nom : `monapp-data`, `monapp-postgres`, `monapp-postgres-sauvegarde` | Copie contrôlée, seule vraie coupure |
| Les Secrets `canevif-base` et `canevif-cles` ont déjà le bon nom | Mots de passe et clés communes restent en place. Seul `monapp-postgres-tls` change : il est refabriqué, car le certificat contient le nom du service |
| Quinze empreintes ou dérivations de clés contiennent l’ancien nom, par exemple `monapp:visitor-link:v1` | Les remplacer casserait tous les liens visiteurs, invitations, codes intégrés et rattachements SSO. Voir « Points contestés » |
| Le texte enregistré d’un tableau, d’un graphique ou d’un document commence par `monapp-table/1`, `monapp-chart/1` ou `monapp-document/1` | Lire les deux, écrire le nouveau |
| Neuf étapes ou contrats de schéma gelés lèvent des codes comme `monapp_facilitator_lock` | Traduits en un point, à la sortie de la base |
| Aucune variable `CANEVIF_*` existante ne porte le nom d’une des 151 variables à renommer | Pas de collision |
| Trois essais lancent d’anciennes versions depuis Git | Ils leur donnent les anciennes variables, depuis le fichier unique |

## L’outil

`scripts/renommage/table.mjs` porte la correspondance, `renommer.mjs` l’applique.

- Douze familles explicites et la liste des 151 variables. Un nom inconnu arrête tout : ce que les lots 77 et 79 ajouteront se verra.
- Dix **coutures** : les noms qui servent à relire des données existantes. L’outil refuse d’écrire tant qu’elles ne sont pas passées à la main dans `server/former-name.mjs`.
- `--controler` échoue si l’ancien nom revient hors des exceptions. Ce sera un essai du job `quality`.
- Il ne lit que les fichiers suivis par Git et n’affiche que le chemin et la ligne.
- Exceptions : étapes de schéma gelées, fichier des anciens noms et son pendant PowerShell, script de passage, l’outil, ses essais, la marche à suivre du passage, cette fiche. Dans les autres fichiers, seuls restent le nom du dépôt `jpfroud/MonApp`, la branche `codex/monapp-apercu` et un dossier réel du poste cité dans un compte rendu.

**Essayé sur une copie jetable**, coutures remplacées aveuglément : 1 128 fichiers changés, 7 renommés ; typage et syntaxe corrects ; seconde passe sans effet. Les six manifestes Kubernetes rendus sont exactement les anciens, renommés, sans objets confondus ; les 27 essais Kubernetes passent. Suite produit : voir « Contrôles du temps A ».

## Plan du temps B

### 1. Coutures, avant le script

`server/former-name.mjs`, sans dépendance, est lu par le serveur, le navigateur, les scripts et les essais. Chaque entrée porte la version où la retirer. PowerShell ne lit pas un module JavaScript : `scripts/windows/ancien-nom.ps1` répète les noms utiles, et un essai compare les deux.

| Couture | Traitement | Retrait |
|---|---|---|
| Variables | Au démarrage et dans chaque outil en ligne de commande, avant toute autre lecture : toute variable `MONAPP_*` arrête le programme, valeur vide comprise. Le message donne le nouveau nom, jamais la valeur. Seules les variables de la liste arrêtent : Kubernetes en donne d’autres à l’ancien nom. Points d’entrée : serveur, `container-storage`, `manage`, `manage-accounts`, `ai/check`, `prepare-organization-sso`, connecteur MCP | 13e |
| Anciens réglages dans `.env` | Compose ne transmet que les variables nommées : un ancien `MONAPP_PASSWORD_REGISTRATION=0` serait ignoré et l’inscription rouverte. Chaque fichier compose transmet un témoin fait des seuls noms encore présents ; non vide, il arrête le démarrage | 13e |
| Relais entre pods | Fait dans la dixième : seule la marque `x-canevif-relay` est retirée. Avant, le compte affiché et l’échéance SSO auraient disparu en silence entre deux pods | fait |
| Scripts Windows | `ancien-nom.ps1` : anciens services et variables lus dans les réglages et conteneurs d’avant, nouveaux écrits, dans les deux sens. Une inscription fermée reste fermée | 13e |
| Contenu enregistré | Lire les deux préfixes, écrire `canevif/table`, `canevif/chart`, `canevif/document`. Un caractère de moins que l’ancien : un texte à la limite de taille reste accepté | jamais : les fichiers exportés s’importent toujours |
| Refus de la base | `monapp_` devient `canevif_` là où l’erreur de PostgreSQL est traduite | avec un futur socle |
| Jetons de connecteur | Accepter `monapp_read_` et `monapp_note_`, donner `canevif_read_` et `canevif_note_` | quand le dernier ancien jeton a expiré ou a été révoqué |
| Témoins visiteur et participant | Voir ci-dessous | 13e |
| Page restée ouverte | Demande avec un en-tête `x-monapp-*` : refus `409 page_outdated`. Liaison en direct sans numéro de version dans son adresse : refus aussi | 13e |
| Stockage du navigateur | Clés, bases IndexedDB et portées reprises à l’ouverture | 13e |
| Presse-papiers | Lire les deux formats, écrire le nouveau | 13e |
| Empreintes et clés dérivées | Valeurs gardées telles quelles, nommées par leur usage | jamais, sauf décision contraire |

**Page restée ouverte.** Le refus est nécessaire à la sécurité. L’en-tête `X-MonApp-Account` empêche une page d’agir au nom d’un autre compte que celui affiché. Un serveur renommé qui l’ignorerait laisserait passer la demande, car plusieurs routes tolèrent son absence. Le refus se place avant toute route. Un navigateur n’ajoute pas d’en-tête à une liaison en direct : la nouvelle page met donc une version dans l’adresse, et son absence vaut « ancienne page ». À vérifier : la page garde alors son texte et propose de se recharger.

**Cookies.**
- `monapp_session` et `__Host-monapp-oidc` ne se convertissent pas : on se reconnecte une fois. L’ancien témoin est effacé à la première réponse. Le passage ferme toutes les sessions **avant** la copie, application arrêtée : elles ne revivent donc pas après un retour.
- `__Host-monapp_visitor` et `__Host-monapp_activity` se convertissent : un visiteur ou un participant n’a pas de compte pour se reconnecter et perdrait ses contributions. Conversion seulement si l’ancien témoin est présent une fois et le nouveau absent. Même jeton, même échéance, mêmes attributs `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, sans `Domain` . Toute réponse qui pose ou efface le nouveau efface aussi l’ancien et ferme sa session, sinon une visite quittée reviendrait. `Set-Cookie` s’ajoute, sans écraser un effacement déjà posé.

**Navigateur.** À chaque ouverture, et pas une seule fois, car un ancien onglet peut encore écrire :
- brouillons : la ligne se copie telle quelle, sans la déchiffrer : le texte scellé contient l’ancien nom, gardé comme les empreintes. Seule la portée qui sert à la retrouver change. L’ancienne s’efface une fois l’écriture confirmée ;
- saisie gardée et vues de tableau : même méthode ; une saisie qu’un ancien onglet écrit encore lui reste, et se reprend à l’ouverture suivante ;
- dernière vue, préférences, accueil : copiées une seule fois, sans effacer, sinon un choix retiré depuis reviendrait. La langue est déjà sous `canevif_language` ;
- une reprise qui échoue n’empêche jamais d’ouvrir le tableau ;
- une déconnexion volontaire efface aussi les anciennes bases ;
- la page efface les anciens caches : `sw.js` ne peut pas lire le fichier des anciens noms ;
- les étapes de connexion en cours (vérification, invitation, activité) sont reprises de la même façon.

### 2. Script de renommage

Fusionner la branche finale, lancer l’inventaire, décider des noms nouveaux, appliquer dans un commit séparé sans autre changement. Relire à la main : guides qui citent une version publiée, `scripts/windows`, politiques réseau, modèles à redessiner (`scripts/templates/build.mjs`), ordre des clés de traduction.

Pour les autres sessions : aucune ne pousse entre l’inventaire et ce commit. Un travail resté local se reprend en y passant le même script avant de fusionner.

### 3. Passage des installations

Neuvième et dixième seulement ; une plus ancienne passe d’abord par la dixième. L’ancien reste intact : volumes montés en lecture seule, aucun effacement.

**Docker et Windows.** Arrêter l’ancien service, copier les deux petits volumes, comparer, démarrer. La base ne se copie pas. `canevif.ps1` le fait seul et convertit `reglages.json` ; il garde l’ancienne installation à côté, comme aujourd’hui. Avec Docker sans script : `scripts/passage-ancien-nom.sh`.

**Kubernetes et OpenShift.** Un script `bash`, et la même suite dans `canevif-kubernetes.ps1` :

1. Vérifier sans rien changer : versions, place et quota pour des volumes en double, droits, aucun volume cible rempli. Refuser tout `monapp` dans la surcouche de l’exploitant : kustomize ignore sans erreur un correctif dont la cible n’existe plus (constaté). Lister les règles réseau du projet qui visent l’ancienne étiquette. Annoncer la durée estimée.
2. Créer les nouveaux volumes et Secrets, service encore ouvert. Si `monapp-postgres-tls` vient de l’organisation, s’arrêter et demander le nouveau : ne jamais le remplacer par un certificat fabriqué. Sur OpenShift, le cluster crée le sien avec le nouveau Service.
3. Sauvegarder et vérifier l’archive. **La coupure commence** : autoscaler retiré, application à zéro, CronJob suspendu, sessions fermées, puis PostgreSQL à zéro.
4. Copier par un Job par volume, chacun avec le compte de son application (1000 pour `monapp-data`, 26 pour la base et les sauvegardes ; celui du projet sur OpenShift). Source en lecture seule jusque dans la déclaration du volume, aucun jeton du cluster, et une règle réseau posée avant qui interdit toute entrée et toute sortie. Pour la base, il refuse une base mal arrêtée (`pg_controldata`, `postmaster.pid`), compare les empreintes de chaque fichier, puis écrit une marque en dernier. PostgreSQL refuse de démarrer sur un volume commencé sans cette marque.
5. Retirer les anciens Service, Route et Ingress : deux Routes ou Ingress du même nom de domaine se gênent. Poser les nouveaux objets. **La coupure finit** quand le nouveau pod répond.
6. Comparer avant et après : comptes, tableaux, liens, versions, rôles et droits. Afficher la durée mesurée.

Une étape interrompue se relance. Avant l’étape 5, l’abandon remet l’ancien en service.

**Garde-fous contre une installation vide à côté de l’ancienne.**
- Kubernetes : la préparation du schéma refuse si le **nom DNS** `monapp` ou `monapp-postgres` existe encore dans le projet. Pas d’essai de connexion : la règle réseau de l’ancienne base la couperait, et l’ancienne passerait pour absente. Valable aussi avec `base-fournie` et `cles-fournies`.
- Docker : `cles.sh` refuse si la base a ses clés et que le nouveau petit volume est vide.

**Base fournie par l’organisation** (`base-fournie`) : pas de copie de la base, seulement `monapp-data` à un seul pod.

### 4. Retour en arrière

| Installation | Vers la dixième | Vers la neuvième |
|---|---|---|
| Windows, Docker | Même base : rien n’est perdu, **si la dixième sait lire les nouveaux préfixes** | Tableaux, graphiques et documents créés ou modifiés depuis s’affichent en texte brut |
| Kubernetes, données du jour du passage | Anciens objets reposés sur les anciens volumes, intacts | idem |
| Kubernetes, données d’aujourd’hui | Archive de la nouvelle base rendue dans l’ancienne, dont la base d’avant reste à côté | même limite que Windows |

**Ce qu’un retour rouvre.** Revenir aux données du jour du passage fait revivre membres retirés, comptes suspendus, liens et jetons révoqués depuis, anciens mots de passe et SSO levé. Le script liste ces écarts, compare inscription, SSO et liens, et demande un accord exprès, comme `-Rouvrir` sous Windows. Les réglages d’avant sont rendus tels quels, jamais reconvertis à la main.

**Ce que la dixième sait déjà, sans rien écrire de nouveau** (`server/former-name.mjs`, essais `tests/product/former-name.test.mjs`) :
- lire les tableaux, graphiques et documents aux deux préfixes, accepter les deux noms de jeton ;
- refuser de démarrer avec un réglage `CANEVIF_*` que la onzième renomme, en donnant le nom attendu sans la valeur ; Compose transmet le nom de ceux qu’il ne connaît pas (`CANEVIF_NON_LUS*`) ;
- refuser par `409 page_outdated` une demande venue d’un onglet de la onzième, dont elle ne lirait pas le compte affiché ;
- laisser passer d’un pod à l’autre les en-têtes `x-canevif-*`, sauf la marque du relais.

**Limites de ce retour.** Un contenu exactement à la taille maximale se lit, mais demande un raccourci d’un caractère pour s’enregistrer. Le texte non envoyé que la onzième a repris dans son propre stockage n’est pas retrouvé par la dixième : l’annoncer, ou garder l’ancienne ligne. Le relais d’appels de groupe, éteint par défaut, ne vérifie pas ses deux réglages de reprise ; les ignorer n’ouvre aucun accès.

**À tenir dans la onzième.** Le script Windows de la dixième lit `services.monapp` : la onzième doit lui faire refuser clairement un retour, jamais répondre « inscription ouverte » pour une inscription fermée. Tout réglage nouveau de la onzième s’ajoute à la liste, sinon la dixième l’ignore.

### 5. Essais

| Sujet | Preuve |
|---|---|
| Contrôle de la CI | L’ancien nom ajouté dans un fichier ordinaire fait échouer ; dans une exception, non |
| Variables | Chacune des 151 refusée avec son nouveau nom, sans valeur au journal ; tous les points d’entrée |
| Empreintes | Valeurs figées calculées par la dixième, comparées à celles de la onzième |
| Données | Base remplie par la vraie image de la dixième : connexion, lien visiteur, invitation, code intégré, jeton, SSO, version ancienne, import d’un export |
| Page ancienne | Vraie page de la dixième ouverte pendant le passage : texte non envoyé retrouvé, aucune action au nom d’un autre compte. Trois moteurs |
| Cookies | Témoin double, falsifié, expiré ; attributs identiques |
| Passage | Compose, Windows, un et plusieurs pods : coupure mesurée, interruption à chaque étape, retour, puis second passage |
| PostgreSQL | Droits comparés avant et après ; le compte de service ne crée toujours rien |
| Réseau | Avec un vrai filtrage : la base n’est joignable que des pods prévus, le Job de copie de personne ; garde-fou vrai même avec l’ancienne base à zéro |
| Relais | Deux pods, mauvais compte affiché, par le pod qui ne tient pas le tableau : 403 sur chaque route ; échéance SSO présente au retour |
| Réglages oubliés | Ancien `.env` avec les trois variables obligatoires converties : refus. Ancien conteneur Windows à l’inscription fermée : toujours fermée |
| Mise à jour suivante | Onzième vers onzième à plusieurs pods, sans coupure |

Le passage sur OpenShift ne s’éprouve ici que par le rendu et une vraie API : aucun cluster OpenShift n’est disponible.

### 6. Passage : ce qui est écrit et essayé

`scripts/passage-ancien-nom.sh` (Docker, Kubernetes, OpenShift, retour), `canevif.ps1` et `canevif-kubernetes.ps1` (Windows, dans les deux sens), guide `docs/operations/passage-ancien-nom.md`.

Banc : cluster `kind` d’un nœud, images de la dixième et de la copie renommée, base de 73 à 90 Mo. À chaque essai : connexion, tableaux, lien visiteur, jeton de lecture, ancienne session fermée. Une sonde extérieure mesure le plus long silence.

| Installation | Passage | Vu par la sonde | Retour, données du jour |
|---|---|---|---|
| Un pod | 24 à 25 s | 24,9 s | 10 à 13 s ; 14 s aux données du passage |
| Plusieurs pods | 31 à 43 s | 28,6 s | 18 à 23 s |
| Base fournie | 22 s | non mesuré | 14 s |
| Surcouche OpenShift, Routes et certificats de service simulés | 26 à 29 s | 25,2 s | 11 à 12 s |
| Docker | 6 à 8 s | 3,8 à 4,1 s | 2 s |

Pannes jouées, l’ancienne version sert de nouveau à chaque fois, avec son nombre de pods, son autoscaler et sa sauvegarde de nuit :
- arrêt brutal (`kill -9`) au début de la copie, pendant, à l’ouverture ; pendant un retour, avant et après l’échange des bases ;
- arrêt demandé pendant la copie ; nouvelle version qui ne démarre pas ; image de copie introuvable, refusée avant la coupure ;
- base en marche ou mal arrêtée, volume déjà rempli, quota trop court, adresse partagée, règle réseau tierce, surcouche à l’ancien nom : refus ;
- onzième posée sans passage, Docker et Kubernetes : refus, avec la commande à lancer ;
- passage, retour, second passage ; réglage fermé depuis : accord demandé.

Trouvé par ces essais et corrigé : tableaux des modèles au mauvais préfixe, jeton de lecture d’avant refusé, droits du volume perdus sous Docker, volumes retenus par des pods ou conteneurs finis, quota mal compté.

**Pas joué** : vrai OpenShift, plusieurs nœuds, vraie image de production (sans interpréteur de commandes ; la copie n’en dépend pas), plusieurs pods avec base fournie, grosse base, PowerShell, navigateurs, mise à jour suivante sans coupure.

## Points contestés

1. **Une nouvelle étape de schéma n’est pas nécessaire.** Traduire les refus à la sortie de la base suffit. Changer `cv_raise` obligerait l’ancienne version à reconnaître des codes inconnus après un retour.
2. **Les empreintes gardent l’ancien texte, sans date de retrait.** Le serveur n’a que l’empreinte d’un jeton et ne peut pas la recalculer. Ces valeurs ne sortent jamais, ni à l’écran, ni au réseau, ni au journal, sauf deux calculées par le navigateur pour les codes intégrés. L’autre voie, reconnaître les deux et écrire la nouvelle, double les calculs sur le chemin des droits sans pouvoir retirer l’ancienne.
3. **Contenu déjà enregistré non réécrit en masse.** Il prend le nouveau préfixe quand quelqu’un le modifie. Réécrire tableaux, versions et journaux changerait des contenus signés ou comparés, pour un texte que personne ne voit.
4. **Textes d’archives renommés aussi** (anciennes specs, plans, journal des changements). L’historique Git garde l’original, et la liste d’exceptions reste courte.

## Nom du dépôt GitHub : au propriétaire

Rien n’est touché. Renommer `jpfroud/MonApp` aurait ces effets, à vérifier le jour venu :

| Sujet | Effet |
|---|---|
| Liens web, `git clone`, publications, PR | GitHub redirige, tant qu’aucun dépôt ne reprend l’ancien nom |
| Bouton de publication | **Casse** : `publier-preversion.yml` appelle `jpfroud/MonApp/.github/workflows/…`, et GitHub ne redirige pas ces appels. À corriger dans le même geste, sur la branche par défaut aussi |
| Sessions Claude Code | Accès donné par nom de dépôt : le redonner, rouvrir les sessions, refaire l’abonnement à la PR nº 5 |
| Registre d’images | Aucune image publiée sous ce nom d’après les workflows ; à confirmer |
| Provenance déjà publiée | Garde l’ancien nom, sans correction possible |

Recommandation : le faire après la onzième, un jour sans session ouverte, avec le bouton corrigé et essayé aussitôt. Garder l’ancien nom inutilisé. Les branches `codex/…` ne gênent personne.

## Contrôles du temps A

Au commit `16dc0d47`, sur une copie jetable renommée par l’outil :

- `former-name-check.test.mjs` : 4 essais sur 4 (familles, nom inconnu, couture oubliée, seconde passe et contrôle).
- Typage, syntaxe de tous les scripts, rendu des six manifestes et 27 essais Kubernetes : corrects.
- Suite produit entière, coutures renommées aveuglément : échecs dans 49 fichiers. La couture du schéma en explique presque tous.
- Ces 49 fichiers rejoués, couture du schéma et modèles remis en place : trois échouent encore, `comment-follows`, `database-gate` et `organization-sso-policy-registry`, et échouent de même **sans renommage** dans ce conteneur.
- `pod-beyond` et `pod-visits` échouaient à cause du relais entre pods, deux d’entre eux par un compte refusé à tort. Avec la correction d’une ligne prévue : 22 sur 22.
- `preversion-button` échouait par une erreur de la table, corrigée. `pod-trials` a échoué une fois en même temps que les autres, puis réussi seul : pas de cause établie.

Pas joué : navigateurs, image Docker, Compose, Windows, cluster, passage lui-même, qui reste à écrire.

## Relectures

### Sécurité, indépendante, lecture seule

Quatre bloquants, sept importants, cinq mineurs. Tous repris ci-dessus ; rien n’est encore codé, donc rien n’est encore corrigé dans le produit.

| Constat | Vérifié ici | Repris dans |
|---|---|---|
| Le relais entre pods effacerait le compte affiché et l’échéance SSO | oui, `pod-relay.mjs:104` | coutures ; l’outil refuse d’écrire avant |
| Compose ignorerait en silence d’anciens réglages de `.env` | oui, `compose.oidc.yaml` | coutures, témoin |
| Le garde-fou Kubernetes par connexion passerait à côté | oui, `postgres.yaml`, règle réseau | garde-fous, nom DNS |
| Le retour rouvre des accès | par lecture | retour en arrière |
| Correctif kustomize sans cible ignoré | oui, par un rendu : code 0, aucun message | passage, étape 1 |
| Inscription Windows rouverte ; témoin quitté qui revient ; compte du Job de copie ; règle réseau du Job ; certificat fourni ; liaison en direct | par lecture | coutures et passage |

Toutes les empreintes conservées en base ou détenues par des tiers étaient déjà repérées par l’outil.

### Sécurité, ajouts à la dixième

Relecture indépendante, lecture seule : aucun bloquant, un important, cinq mineurs. Corrigés : l’onglet de la onzième resté ouvert, et le lecteur oublié de `src/App.tsx`. Les autres sont dans « Limites » et « À tenir ».

### Sécurité, passage des installations

Relecture indépendante, en lecture seule, du script et de ses garde-fous. Premier avis : trois bloquants (aucune sortie après une panne à l’ouverture ; ni reprise ni retour après un arrêt brutal pendant la copie ; une erreur du cluster prise pour « application arrêtée ») et neuf importants. Tous corrigés.

Second avis, sur le code corrigé : plus de bloquant, dix constats résolus, deux partiels, six défauts nouveaux dont trois importants. Tous corrigés ensuite, et les pannes correspondantes rejouées ; cette dernière correction n’a pas été relue une troisième fois.

Reste à voir au temps B, sur le code : les quatre bloquants du plan qui concernent le produit (réglages, relais, retour, garde-fou). Un projet qui interdit toute sortie par défaut n’a pas été essayé avec une base fournie ; une règle réseau dédiée est posée pour ce cas.

### Sécurité, onzième, sur le code

Relecture indépendante, en lecture seule, des quatre bloquants du plan et de tout le lot. Aucun bloquant.

| Constat | Suite |
|---|---|
| Relais entre pods, réglages oubliés | Résolus |
| À plusieurs pods, le garde-fou n’était que dans le Job du schéma, que les pods n’attendent pas | Corrigé : chaque pod refuse aussi de démarrer |
| Le script de passage suivait le contexte `kubectl` du moment | Corrigé : figé au départ, affiché |
| Une règle réseau de l’exploitant nommée `monapp-…` passait inaperçue | Corrigé : seuls les noms livrés sont écartés |
| Correctifs d’un dossier voisin non lus | Corrigé, et les réglages sont comparés avant le passage |
| Le retour Windows ne comparait que deux réglages | Corrigé : tous, nommés |
| Volumes Docker réutilisables après un retour | Corrigé : marqués, refusés au démarrage |
| Contrôle sauté si le Deployment ou le pod de la base a disparu | Corrigé : accord demandé ou arrêt |
| Le superviseur des appels de groupe et la sonde de santé ne refusent pas un ancien réglage | Gardé : aucun accès ouvert, option éteinte par défaut, serveur déjà arrêté |
| Une réponse lente peut remettre l’ancien témoin d’un visiteur | Gardé : aucun droit mêlé, le visiteur rouvre son lien |

### Technique (`plan-eng-review`)

Aucune question posée au propriétaire, selon sa consigne d’autonomie : l’option recommandée est prise et notée. Mise à jour de GStack refusée, sa version est épinglée. La relecture de sécurité tient lieu d’avis extérieur ; aucun autre modèle n’a été consulté.

1. [CRITICAL] (9/10) `server/facilitator-locks.mjs:81` : le serveur compare le texte des déclencheurs aux étapes gelées. Renommer leurs codes l’empêche de reconnaître sa base. Couture gardée, prouvée par l’essai.
2. [CRITICAL] (9/10) `scripts/windows/canevif.ps1`, `Revenir` : un retour garde la même base. La dixième lirait des préfixes qu’elle ne connaît pas. Trois ajouts à la dixième proposés.
3. [INFORMATIONAL] (9/10) `public/sw.js:1` : ce fichier ne passe pas par la compilation et ne peut pas lire les anciens noms. Le nettoyage passe dans la page.
4. [INFORMATIONAL] (9/10) `src/Canvas.tsx:1152` : `canevif-table/1` compterait un caractère de plus que l’ancien et dépasserait la taille d’un tableau plein. Préfixe `canevif/table`, plus court.
5. [INFORMATIONAL] (8/10) copie du volume : sa durée suit la taille de la base. Une base répliquée couperait quelques secondes seulement, avec un compte et des règles de plus. Copie simple retenue, durée annoncée avant.

```text
ouvert ── vérifier ── créer volumes ──┐ coupure
                                      ├─ sauvegarder, fermer les sessions, arrêter
        abandon : ancien relancé ◄────┤─ copier ── comparer ── marquer
                                      └─ retirer Service et Route ── poser ── répond ── ouvert
ancien volume intact du début à la fin ; retour = anciens objets reposés dessus
```

**Hors périmètre :** renommer le dépôt GitHub, réécrire les contenus en masse, passer depuis la huitième ou avant, supprimer un ancien volume.

**Ordre et parallélisme :** coutures, puis script, puis passage. Une seule session : les trois touchent les mêmes fichiers.

## Contrôles du temps B

Joués le 25 décembre 2026 sur la copie renommée, en local. Les images et paquets de la dixième (`f280b332`) et de la onzième sont ceux de production, construits ici et jamais publiés. Le rebasage sur `c657beb9`, fait après, n’apporte que le vote, le guide et des essais ; les essais touchés ont été rejoués.

| Contrôle | Résultat |
|---|---|
| Contrôle de l’ancien nom, traductions, types, secrets | Réussis |
| Suite produit entière sur PostgreSQL | 5 écarts attendus, propres à SQLite. `pod-relay` et `pod-trials` ont dépassé leur délai pendant que d’autres essais tournaient ; rejoués seuls deux fois : 16 sur 16 |
| Manifestes Kubernetes comparés aux anciens | 27 sur 27, une différence de plus, écrite et voulue |
| Chromium, suite entière | 2 590 réussis, 273 ignorés, 33 échecs. Rejoués seuls : 27 réussis, 6 échecs |
| Ces 6 échecs, sur la dixième d’origine | Les mêmes, un pour un : ils ne viennent pas du renommage. `shape-rotation` et `tag-colors` sont corrigés depuis dans la dixième, et rejoués ici. `canvas-position-publication`, `kept-typing` (onglet fermé) et `mural-import` à 390 px passent sur GitHub (`741f7f8d`), avec le navigateur du projet ; celui de ce poste est d’une autre version |
| Même Chromium, vraie dixième puis onzième | Brouillon envoyé, saisie rouverte, préférences reprises, reconnexion demandée |
| Docker, `passage-ancien-nom.sh` | Coupure de 16 s, retour en 2 s ; « up » sans passage refusé, avant comme après un retour |
| Kubernetes, un pod | Coupure de 26 s, retour en 12 s ; Deployment effacé : accord demandé |
| Kubernetes, plusieurs pods | Coupure de 40 s, retour en 22 s ; manifestes posés sans passage : les deux pods et le Job refusent, la dixième sert toujours |
| Kubernetes, base fournie | Coupure de 30 s, retour en 23 s ; même refus sans passage |
| Script Windows, vrai Docker | Mise à jour, retour, mise à jour : données gardées |
| Script Windows, vrai Kubernetes, un et deux pods | Mise à jour, retour, reprise, désinstallation, réinstallation : données gardées ; 53 à 90 s de coupure, sur un poste chargé |
| Onzième puis version suivante, deux pods, 120 pages | 14 363 écritures confirmées et gardées, aucune demande refusée, dans les deux sens |

Partout, le compte, les tableaux, le jeton de lecture et le lien visiteur donnés avant marchent après, et les sessions d’avant sont fermées.

**Pas joués ici** : Firefox et WebKit (CI), Windows PowerShell 5.1 et Docker Desktop, vrai OpenShift, plusieurs nœuds, base de plusieurs gigaoctets.

## Décisions prises en autonomie

| Choix | Autre option | Pourquoi | Revenir en arrière |
|---|---|---|---|
| Convertir les témoins visiteur et participant | Les perdre | Sans compte, ils ne retrouveraient pas leurs contributions | Retirer la couture |
| Fermer toutes les sessions au passage | Les laisser expirer | Un ancien témoin ne doit pas revivre après un retour | Aucun besoin |
| Refuser les demandes d’une ancienne page | Les accepter | Son contrôle de compte serait ignoré | Retirer la couture à la 13e |
| Codes d’erreur traduits à la sortie de la base (accord de la session parente) | Étape de schéma | Aucune base changée | Retirer la traduction |
| Textes d’empreinte gardés en exception, avec leur raison (accord de la session parente) | Les renommer | Liens et invitations déjà donnés resteraient sinon lettre morte ; rien n’en est visible | Aucun besoin |
| La dixième refuse les onglets de la onzième | Les laisser agir | Trouvé en relecture : ils agiraient au nom d’un autre compte | Retirer une ligne de `index.mjs` |
| Réglages comparés un par un au retour, tout écart demande un accord | Ne comparer que l’inscription | Un lien visiteur ou un SSO fermé se rouvrirait en silence | Raccourcir la comparaison |
| Anciens objets gardés dans un Secret | Une ConfigMap | Une Route peut contenir la clé de son certificat | Aucun besoin |
| Textes scellés du navigateur copiés sans les ouvrir | Les déchiffrer et les resceller | Marche hors connexion, avant que la clé soit rendue | Aucun besoin |
| Anciennes bases du navigateur vidées, gardées jusqu’à la 13e | Les supprimer | Un ancien onglet peut encore y écrire | Une ligne à la 13e |
| Cookies convertis sur `/api/` seulement | Partout | Un fichier peut se garder dans un cache partagé, avec le témoin d’une personne | Aucun besoin |
| Liste connue de réglages refusés | Refuser tout `MONAPP_*` | Kubernetes donne lui-même `MONAPP_PORT` tant que l’ancien Service existe | Aucun besoin |
| ConfigMaps étiquetées `canevif-reglages` | `canevif`, comme le Deployment | `kubectl apply -l` poserait l’application avant le schéma | Aucun besoin |
| Windows, Docker : la base reste en place, les petits volumes se complètent | Tout copier | Rien à perdre dans un sens ni dans l’autre | Script de la dixième |
| Windows, Kubernetes : la base de destination se range dans `.avant-…` | L’écraser | Rien n’est effacé ; compter la place | L’effacer soi-même |
| Guide, page et contrôles de la dixième laissés à l’ancien nom ; `guide-preversion-suivante.md` pour la suite | Tout renommer | Le bouton lit ces trois documents sur la branche et les publie avec la dixième : renommés, leurs commandes y seraient fausses | Fait : l’exception et les deux documents « suivante » sont retirés (`c0e3d603`) |
| Copie de fichiers, base arrêtée | Réplique PostgreSQL | Plus simple à vérifier et à abandonner | Ancien volume intact |

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | relecture de sécurité indépendante | Independent 2nd opinion | 1 | issues_open | 4 bloquants, 7 importants, 5 mineurs, repris au plan |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | issues_open | 5, repris au plan |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | — |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **OUTSIDE COVERAGE:** relecture de sécurité terminée ; aucun autre fournisseur consulté.
- **VERDICT:** plan prêt pour le temps B ; ses quatre bloquants de sécurité ont une réponse écrite, à rejuger sur le code. Les ajouts à la dixième sont faits et relus.

NO UNRESOLVED DECISIONS
