# Administration générale de Canevif : activation, usage et retour

Un contrat de base de données facultatif, `sqlite-application-administration-v1`, ouvre une page « Administration générale » à quelques personnes désignées. Elles règlent les liens visiteurs pour toute l’installation, voient les espaces et les comptes, confient un espace, suspendent un compte. **Il est absent par défaut**, aucun démarrage ne l’installe, et une fois installé rien ne change tant que personne n’est désigné.

**Ce rôle ne donne accès à aucun tableau** : ni titre, ni contenu, ni salon. Il montre en revanche le nom, l’adresse et les espaces de tous les comptes. À n’accorder qu’à des personnes habilitées à les voir.

## Activer

Suivre les étapes de [l’administration avancée](administration-avancee.md#activer) : sauvegarde, essai sur une copie, image à jour partout. Seul le nom du contrat change ; il entraîne les trois autres.

```sh
docker compose run --rm --no-deps schema node server/postgres/manage.mjs migrate --contract application-administration
```

Puis désigner une personne qui a déjà un compte :

```sh
node server/manage-accounts.mjs administrator --email <adresse> --add
```

Elle trouve « Administration générale » en bas de la colonne de gauche de l’accueil, dans le menu de son compte et dans celui des espaces, après avoir rechargé la page. « Administration de l’espace », juste à côté, ne règle que l’espace ouvert. Dix personnes au plus. Si un espace impose la connexion de l’organisation, il faut aussi s’être connecté par elle : la commande le signale.

Sur un PC Windows, `canevif.ps1` du paquet d’essai installe ce contrat et demande qui désigner : voir le [guide](guide-preversion-suivante.md#essayer-sur-un-pc-windows-avec-docker).

## Commandes de l’exploitation

| Commande `manage-accounts.mjs administrator` | Effet |
|---|---|
| sans option | Liste les personnes désignées |
| `--email <adresse> --add` ou `--remove` | Désigne ou retire. Aucune page ne le permet. Les réglages restent en vigueur même si plus personne n’est désigné |
| `--email <adresse> --reactivate` | Lève une suspension faite dans la page |
| `--reset-settings` | Rend les réglages généraux à leur état de départ, qui ne limite rien |

Un contrat incomplet refuse le démarrage, comme les autres contrats : servir sans ses déclencheurs laisserait entrer un compte suspendu. Le message de refus donne la commande de réparation. Arrêter l’instance, sauvegarder la base, puis :

```sh
docker compose run --rm --no-deps schema node server/postgres/manage.mjs repair
```

Sur OpenShift, mettre `["node","server/postgres/manage.mjs","repair"]` à la place de la commande de l’étape `schema` ([comment faire](postgresql.md)), puis remettre `migrate` : sans cela, le schéma ne se met plus à jour. La commande prend le compte propriétaire du schéma. Elle remet les protections de ce contrat, ferme les sessions, accès et tableaux intégrés qu’un compte suspendu entre-temps avait gardés, et le note au journal. Une table manquante, ou une protection perdue ailleurs, l’annule : il faut alors une sauvegarde saine. Redémarrer ensuite.

## Ouvrir les liens visiteurs, de bout en bout

La rubrique « Visiteurs » montre l’état de chaque condition.

1. **Exploitation** : `MONAPP_VISITOR_LINKS=1`, et `MONAPP_VISITOR_CONTRIBUTION=1` pour laisser modifier. HTTPS est nécessaire.
2. **Administration générale** : la règle commune. C’est un maximum ; au départ elle ne limite rien.
3. **Propriétaire de l’espace** : « Administration › Partage et visiteurs ». Il choisit les classifications ouvertes. Si l’espace n’en publie aucune, il coche « Tableaux sans classification ». En publier une plus tard referme ces liens.
4. **Connexion obligatoire** : la règle commune, puis le propriétaire de l’espace, doivent l’autoriser.
5. **Propriétaire du tableau** : « Partager », puis « Toute autre personne avec le lien ».

Resserrer la règle supprime les liens qui la dépassent et ferme leurs visites. La desserrer ne les rend pas. Les intégrations publiques et les activités ouvertes au public ne dépendent pas de cette règle.

## Suspendre un compte, confier un espace

Suspendre ferme les sessions et le direct, et retire les liens visiteurs, invitations, jetons et intégrations de la personne. La réactivation ne les rend pas. Impossible sur soi-même, sur une autre personne désignée, ou sur un compte géré par l’annuaire.

Un espace se confie quand son propriétaire est suspendu par l’annuaire, ou ici depuis sept jours au moins. En urgence, l’exploitation utilise `manage-accounts.mjs owner` (voir le [runbook](runbook.md)). Une personne désignée ne peut pas se confier un espace.

## Revenir en arrière

| Image de retour | Résultat |
|---|---|
| Ne connaît pas ce contrat, mode classique, sans verrous V3, visiteurs V13 ni compteurs ou compensation de réactions (`63cd2828` et `e45dd7c` essayés) | Elle démarre. La page disparaît, mais **les suspensions tiennent** et aucun lien ne dépasse le mode et la durée choisis : la base les refuse. La partie « connexion obligatoire » de la règle est ignorée ; les liens créés entre-temps sont triés au retour. La création d’espaces redevient ouverte à tous |
| Mode roulant, ou un des autres contrats présent | Elle refuse de démarrer, sans rien écrire |

Sous une image antérieure, pour lever une suspension, lancer `--reactivate` avec l’image à jour. De retour, rôles, réglages, suspensions et journal sont inchangés. Aucune commande ne retire le contrat : restaurer la sauvegarde d’avant l’activation, en perdant ce qui a été écrit depuis.

## Limites

- « Dernière connexion » est celle de la plus récente session encore ouverte : Canevif ne garde pas les sessions fermées.
- Une personne désignée peut suspendre un propriétaire puis, sept jours après, confier l’espace à quelqu’un avec qui elle s’entend. Les deux gestes sont au journal ; rien ne l’empêche.
- Une migration de base de données (lot 44) devra reprendre ces tables et leurs déclencheurs.
