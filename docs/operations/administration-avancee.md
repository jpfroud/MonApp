# Administration avancée d’un espace : activation et retour

Un contrat de base de données facultatif, `sqlite-workspace-administration-v1`, permet à plusieurs personnes d’administrer un espace, à son propriétaire de le céder, et à qui l’administre de désactiver puis réactiver un membre. **Il est absent par défaut.** Aucun démarrage ne l’installe, dans aucun mode. Sans lui, l’interface ne montre aucune de ces commandes et le serveur répond 404.

Il contient aussi, d’avance, les tables des invités, des fichiers autorisés et des couleurs de l’espace. Elles restent vides tant que ces fonctions ne sont pas livrées. Aucune table existante n’est modifiée.

## Activer

C’est à l’exploitant de le décider et de le lancer.

1. Déployer partout une image qui connaît ce contrat, et attendre la fin de tous les processus antérieurs. L’image de retour doit le connaître aussi, si le mode est roulant.
2. Essayer d’abord sur une copie, sauvegarde et restauration comprises.
3. En mode classique, arrêter l’instance. En mode roulant, les processus à jour peuvent continuer à servir.
4. Lancer, avec le compte de service et le montage habituels :

```sh
node scripts/migrate-workspace-administration.mjs --db "$MONAPP_DB" --backup /var/lib/monapp/monapp-avant-administration.sqlite --legacy-drained --rollback-ready
```

`--backup` désigne un fichier qui n’existe pas encore. La commande sauvegarde la base et vérifie son intégrité avant d’écrire. Relancée sur une base déjà activée, elle ne change rien. `--legacy-drained` et `--rollback-ready` attestent les étapes 1 et 2 : ne pas les ajouter sans les avoir faites.

5. Redémarrer en mode classique, puis vérifier les sondes. Dans **Administration › Membres**, le menu d’une personne propose « Nommer administrateur ».

Une fois le contrat actif, le serveur exige sur les écritures de l’administration l’en-tête `X-MonApp-Account`, et l’accès affiché (`expectedRole`) pour changer un rôle dans un salon. L’interface les envoie toujours ; un script maison doit les ajouter.

## Désactiver un membre

Dans **Administration › Membres**, « Désactiver » retire à la personne tous ses accès à l’espace et garde de quoi les lui rendre. Ses tableaux restent à elle : les autres y gardent leur accès, elle ne les ouvre plus. L’onglet « Désactivés » permet de la réactiver ou de refuser sa demande ; après un refus, elle attend sept jours avant de redemander.

- Un compte géré par l’annuaire se suspend dans l’annuaire.
- Pour retirer pour de bon une personne désactivée, la réactiver, puis la retirer : c’est le retrait qui transmet ses tableaux.
- Un administrateur désactivé laisse ses liens d’invitation valables. Les révoquer dans l’onglet « Invitations » si besoin.
- Dans un espace, une personne fait au plus 500 nominations, retraits, désactivations et réactivations par 24 heures, et tous les membres hors propriétaire 2 000 ensemble. Au-delà, le serveur refuse et l’explique. Les retraits sont comptés même sans ce contrat.

## Revenir en arrière

| Image de retour | Résultat |
|---|---|
| Connaît le contrat | Tout continue. |
| Antérieure, mode classique, aucun autre contrat facultatif (verrous V3, visiteurs V13, compteurs ou compensation de réactions) | Elle démarre et ignore ces tables. |
| Antérieure, mode roulant, ou autre contrat facultatif présent | Elle refuse de démarrer, sans rien écrire. |

Quand une image antérieure sert la base :

- un administrateur redevient simple membre ;
- après une cession, le nouveau propriétaire le reste : le rôle est dans la table d’origine ;
- une personne désactivée reste dehors, même avec un lien d’invitation valable : la base refuse son entrée, et ses propres tableaux lui restent fermés ;
- un lien d’invité ne marche plus, il ne fait donc entrer aucun membre ;
- **un invité déjà entré redevient membre.** Avant ce retour, retirer les invités qui ne doivent pas le devenir. Sans objet tant que les invités ne sont pas livrés.

De retour sur une image à jour, administrateurs et désactivations sont inchangés.

Aucune commande ne retire le contrat. Pour s’en défaire, restaurer la sauvegarde faite avant l’activation : tout ce qui a été écrit depuis est perdu.

## Connexion obligatoire par fournisseur d’identité

Avant une cession, le serveur vérifie que la future personne propriétaire est active et liée au fournisseur. Si l’annuaire la suspend **plus tard**, l’espace se ferme à la relance suivante, jusqu’à sa réactivation ; les autres espaces sont servis. Voir [Un espace fermé au démarrage](runbook.md#un-espace-fermé-au-démarrage). Faire céder l’espace avant de suspendre son propriétaire dans l’annuaire.
