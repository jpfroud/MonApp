# Administration avancée d’un espace : activation et retour

Un contrat de base de données facultatif, `sqlite-workspace-administration-v1`, permet à plusieurs personnes d’administrer un espace, à son propriétaire de le céder, et à qui l’administre de désactiver puis réactiver un membre. **Il est absent par défaut.** Aucun démarrage ne l’installe, dans aucun mode. Sans lui, l’interface ne montre aucune de ces commandes et le serveur répond 404.

Il permet aussi d’inviter une personne comme « invité ». Il permet de fermer des types de fichiers aux invités. Il range aussi les couleurs de l’espace, proposées dans ses tableaux. Aucune table existante n’est modifiée.

La même commande installe un second contrat, `sqlite-organization-visitor-options-v1` : une seule table, pour [les visiteurs sous connexion obligatoire et la durée de leurs liens](#ouvrir-les-visiteurs-sous-connexion-obligatoire). L’installer n’ouvre rien. Sur une base déjà activée avant cet ajout, relancer la commande n’installe que ce qui manque.

Elle installe enfin un troisième contrat, `sqlite-space-openings-v1` : quatre tables, pour [les espaces à rejoindre](#laisser-rejoindre-un-espace) et les notifications que chacun coupe. L’installer ne rend aucun espace visible et ne coupe aucun avis. Il ajoute trois avis dans la cloche : première entrée dans un de ses tableaux, arrivée par son invitation, animation confiée.

Avec l’option `--application`, elle installe aussi l’[administration générale](administration-generale.md), pour toute l’installation. Sans cette option, elle ne l’installe pas.

## Activer

C’est à l’exploitant de le décider et de le lancer.

1. Déployer partout une image qui connaît ce contrat, et attendre la fin de tous les processus antérieurs. L’image de retour doit le connaître aussi, si le mode est roulant.
2. Essayer d’abord sur une copie, sauvegarde et restauration comprises.
3. En mode classique, arrêter l’instance. En mode roulant, les processus à jour peuvent continuer à servir.
4. Lancer, avec le compte de service et le montage habituels :

```sh
node scripts/migrate-workspace-administration.mjs --db "$MONAPP_DB" --backup /var/lib/monapp/monapp-avant-administration.sqlite --legacy-drained --rollback-ready
```

`--backup` désigne un fichier qui n’existe pas encore. La commande sauvegarde la base et vérifie son intégrité avant d’écrire. Relancée sur une base qui porte les trois contrats, elle ne change rien. `--legacy-drained` et `--rollback-ready` attestent les étapes 1 et 2 : ne pas les ajouter sans les avoir faites.

5. Redémarrer en mode classique, puis vérifier les sondes. Dans **Administration › Membres**, le menu d’une personne propose « Nommer administrateur ».

Une fois le contrat actif, le serveur exige sur les écritures de l’administration l’en-tête `X-MonApp-Account`, et l’accès affiché (`expectedRole`) pour changer un rôle dans un salon. L’interface les envoie toujours ; un script maison doit les ajouter.

## Désactiver un membre

Dans **Administration › Membres**, « Désactiver » retire à la personne tous ses accès à l’espace et garde de quoi les lui rendre. Ses tableaux restent à elle : les autres y gardent leur accès, elle ne les ouvre plus. L’onglet « Désactivés » permet de la réactiver ou de refuser sa demande ; après un refus, elle attend sept jours avant de redemander.

- Un compte géré par l’annuaire se suspend dans l’annuaire.
- Pour retirer pour de bon une personne désactivée, la réactiver, puis la retirer : c’est le retrait qui transmet ses tableaux.
- Un administrateur désactivé laisse ses liens d’invitation valables. Les révoquer dans l’onglet « Invitations » si besoin.
- Dans un espace, une personne fait au plus 500 nominations, conversions, retraits, désactivations et réactivations par 24 heures, et tous les membres hors propriétaire 2 000 ensemble. Au-delà, le serveur refuse et l’explique ; chacun garde 50 gestes, même quand d’autres ont rempli le plafond commun. Les retraits sont comptés même sans ce contrat. Quitter un espace n’est jamais refusé pour cette raison, mais après cinq départs dans la journée la même personne attend le lendemain pour y revenir.

## Inviter une personne extérieure à l’équipe

« Inviter » propose « Membre » ou « Invité ». Un invité travaille dans les tableaux des salons qu’on lui ouvre. Il ne crée, ne duplique et ne reçoit aucun tableau de l’espace, n’invite personne, n’ouvre pas les tableaux accessibles à tout l’espace et ne télécharge pas l’archive réimportable d’un tableau. Il peut copier un contenu qu’il lit : seul un niveau de classification qui restreint la copie l’en empêche.

Dans **Administration › Membres**, ⋮ convertit un membre en invité, ou l’inverse. Une personne qui possède un tableau de l’espace le transmet d’abord ; un compte géré par l’annuaire reste membre.

## Fermer des fichiers aux invités

**Administration › Partage et visiteurs › Fichiers ouverts aux invités** : tous, tous sauf certains types, seulement certains types, ou aucun. Un fichier fermé garde son nom dans la liste ; un invité ne peut ni l’ouvrir, ni le télécharger, ni en voir la vignette ou les sous-titres, ni le retirer. La règle vaut aussi pour les fichiers qu’il a ajoutés. Un membre n’est jamais concerné, et un visiteur par lien n’a accès à aucun fichier.

- Un administrateur ferme des types ; seul le propriétaire en rouvre pour les invités. Un administrateur peut toujours convertir un invité en membre : le journal le garde.
- Le changement vaut tout de suite. Un fichier déjà téléchargé ne se reprend pas.
- Ce qui est posé sur le tableau reste visible, pages extraites d’un PDF et images collées comprises. Une couverture de tableau prise sur un PDF en montre la première page. Pour le protéger, utiliser la classification.
- Une archive ZIP peut contenir n’importe quel document : fermer aussi « Archives ZIP » pour fermer vraiment un type.

## Ouvrir les visiteurs sous connexion obligatoire

Quand la connexion de l’organisation est obligatoire, tous ses liens visiteurs sont fermés. Trois gestes les ouvrent, dans cet ordre :

1. **Exploitant** : `MONAPP_VISITOR_LINKS=1` pour la lecture, plus `MONAPP_VISITOR_CONTRIBUTION=1` pour écrire, et la commande d’activation ci-dessus. Conséquence : le serveur accepte des requêtes de personnes sans compte. Les tableaux personnels peuvent aussitôt donner un lien ; ceux d’une organisation restent fermés.
2. **Propriétaire de l’organisation**, identité vérifiée : **Administration › Partage et visiteurs › Visiteurs et connexion obligatoire**, puis choisir les classifications dans « Liens visiteurs de l’organisation ». Conséquence : qui tient un lien entre sans passer par le fournisseur d’identité, sur ce seul tableau.
3. **Propriétaire du tableau** : **Partager**, « Toute autre personne avec le lien ».

- Un administrateur lit ce réglage sans pouvoir le changer. Chaque changement est inscrit au journal, retire les liens déjà donnés et ferme les visites en cours.
- L’accord vaut pour la connexion obligatoire telle qu’elle est ce jour-là. La régler de nouveau, ou la rendre obligatoire après coup, referme tout : le propriétaire accorde de nouveau.
- L’accord suit la personne qui l’a donné. Après une cession de l’espace, il tombe et la nouvelle personne propriétaire l’accorde à son tour. Si cette personne est suspendue par l’annuaire, les liens donnés sous son accord sont retirés : à son retour, il faut en créer de nouveaux.
- Durée maximale d’un lien, comptée depuis sa création même s’il est prolongé : sept jours tant que personne ne l’a changée ; de 1 jour à 1 an ensuite. Une visite, elle, se referme après sept jours au plus : le visiteur rouvre le lien.
- Le lien d’un tableau personnel dure un an au plus.
- Un tableau archivé, une classification restrictive ou retirée de la liste, un propriétaire d’organisation suspendu : le lien se ferme toujours.

## Laisser rejoindre un espace

**Administration › Membres › Rejoindre l’espace**, pour le propriétaire et les administrateurs : sur invitation seulement (au départ), visible sur demande, ou visible en entrée libre.

- « Visible » veut dire visible de **tous les comptes de l’installation** : nom de l’espace, nom du propriétaire, nombre de membres. Avec l’inscription par mot de passe ouverte, quiconque crée un compte le voit, et y entre si l’entrée est libre. `MONAPP_PASSWORD_REGISTRATION=0` ferme cette inscription.
- Un espace en connexion obligatoire ne paraît qu’à une identité vérifiée.
- Entrer donne le rôle membre, sans aucun salon. Un membre peut créer des tableaux, ouvrir ceux dont l’accès par lien vaut pour tout l’espace, et lire l’adresse des personnes qu’il ajoute à ses tableaux.
- Une personne retirée, refusée, ou invitée puis partie doit demander. Le journal sert à retrouver les retraits antérieurs à ce contrat ; il garde les 10 000 derniers.
- Bornes : 100 demandes en attente par espace, 10 demandes récentes par compte, 30 jours chacune. L’entrée libre s’arrête à 150 membres et à 50 entrées par jour. Cinq espaces visibles par propriétaire. Fermer l’espace écarte toutes les demandes d’un coup.

## Remplacer un propriétaire parti pour de bon

Un propriétaire présent cède lui-même son espace. S’il est parti et ne peut plus le faire, l’exploitant confie l’espace à une personne active qui en est déjà membre. La commande marche avec ou sans le contrat, serveur en marche ou arrêté. Rien dans l’application ne la propose.

```sh
node server/manage-accounts.mjs owner --db "$MONAPP_DB" --organization <identifiant de l’espace>
node server/manage-accounts.mjs owner --db "$MONAPP_DB" --organization <identifiant de l’espace> --from <ancien propriétaire> --to <membre> --owner-gone
```

La première ligne montre le propriétaire et les membres, avec ce qui empêche certains de recevoir l’espace. La seconde change le propriétaire. `--owner-gone` atteste que le départ a été vérifié auprès de l’organisation : ne pas l’ajouter sur la seule demande d’un membre.

- Refusés : personne extérieure, invitée, désactivée, suspendue par l’annuaire, déjà propriétaire de 20 espaces, ou non liée au fournisseur quand la connexion obligatoire est active.
- L’ancien propriétaire reste simple membre et garde ses tableaux. Le nouveau peut ensuite le retirer et choisir qui les reçoit.
- Le journal de l’espace garde deux lignes, « Espace confié à une autre personne par l’exploitation », sans nom d’exploitant : noter ailleurs qui l’a décidé.
- Un espace fermé au démarrage rouvre sans relance.
- Pour revenir en arrière, relancer la commande en échangeant les deux personnes. Un administrateur devenu propriétaire puis remplacé redevient simple membre.

## Revenir en arrière

| Image de retour | Résultat |
|---|---|
| Connaît le contrat, les invités les fichiers fermés et les couleurs de l’espace | Tout continue. |
| Connaît les invités, mais pas les fichiers fermés | Elle démarre et les invités le restent, mais **elle leur rouvre tous les fichiers**, et les partages d’un invité propriétaire remarchent. |
| Connaît les fichiers fermés, mais pas les couleurs | Tout continue ; les couleurs restent en base, sans être proposées. |
| Connaît le contrat, mais pas les invités (`43a657c5` à la livraison des invités) | Elle démarre. Administrateurs et désactivations tiennent ; les invités redeviennent membres tant qu’elle sert, et les fichiers fermés leur sont rouverts. |
| Connaît le contrat, mais pas les réglages des visiteurs | En mode classique, elle démarre et ferme les liens donnés avec ces réglages. En mode roulant, elle refuse de démarrer. |
| Connaît les deux premiers contrats, mais pas les espaces à rejoindre (`63cd2828` compris) | En mode classique, elle démarre. En mode roulant, **elle refuse de démarrer** dès que ces tables existent. |
| Ne connaît pas l’[administration générale](administration-generale.md#revenir-en-arrière), installée avec `--application` | En mode classique, elle démarre, et les suspensions tiennent. En mode roulant, elle refuse de démarrer. |
| Antérieure, mode classique, aucun autre contrat facultatif (verrous V3, visiteurs V13, compteurs ou compensation de réactions) | Elle démarre et ignore ces tables. |
| Antérieure, mode roulant, ou autre contrat facultatif présent | Elle refuse de démarrer, sans rien écrire. |

Quand une image antérieure sert la base :

- un administrateur redevient simple membre ;
- après une cession, le nouveau propriétaire le reste : le rôle est dans la table d’origine ;
- aucun lien visiteur n’est plus ouvert qu’avant : sous connexion obligatoire, tous se ferment ; ailleurs, ceux donnés après un réglage de l’organisation se ferment, et il faut les redonner. Cette image ne connaît pas la durée maximale choisie : un lien **créé sous elle** peut durer sept jours. Fermer d’abord les liens visiteurs de l’organisation si son maximum est plus court. De retour sur une image à jour, ces liens sont retirés ;
- un lien long d’un tableau personnel continue d’ouvrir jusqu’à sa date, et se retire depuis **Partager** ;
- une personne désactivée reste dehors, même avec un lien d’invitation valable : la base refuse son entrée, et ses propres tableaux lui restent fermés ;
- aucun espace n’est proposé, personne n’y entre sans invitation, et les notifications coupées sont de nouveau envoyées. Réglages, demandes et choix attendent le retour d’une image à jour ;
- un lien d’invité ne marche plus, il ne fait donc entrer aucun membre ;
- **un invité déjà entré redevient membre.** Avant ce retour, retirer les invités qui ne doivent pas le devenir. De retour sur une image à jour, il est de nouveau invité, mais garde les tableaux qu’il a créés entre-temps : il y écrit, sans pouvoir les partager ; les liens et jetons qu’il en avait donnés ne marchent plus tant qu’il est invité. S’il redevient membre, ceux qui n’ont pas expiré remarchent : les retirer d’abord si besoin. Les transmettre en le retirant, ou le convertir en membre.

De retour sur une image à jour, administrateurs, invités et désactivations sont inchangés.

Aucune commande ne retire le contrat. Pour s’en défaire, restaurer la sauvegarde faite avant l’activation : tout ce qui a été écrit depuis est perdu.

## Connexion obligatoire par fournisseur d’identité

Avant une cession, le serveur vérifie que la future personne propriétaire est active et liée au fournisseur. Si l’annuaire la suspend **plus tard**, l’espace se ferme à la relance suivante, jusqu’à sa réactivation ; les autres espaces sont servis. Voir [Un espace fermé au démarrage](runbook.md#un-espace-fermé-au-démarrage). Faire céder l’espace avant de suspendre son propriétaire dans l’annuaire.
