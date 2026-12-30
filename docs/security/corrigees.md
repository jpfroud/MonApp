# Faiblesses corrigées, en clair

Ce qu’une version publiée laissait faire, et ce que la suivante ferme. Écrit après la mise en ligne du correctif, jamais avant. Trouvées par le projet lui-même, en relisant et en essayant. Les gravités sont proposées par le projet : une personne doit encore les relire. Les versions d’avant la 1.0.5 n’ont pas été examinées une par une : les supposer touchées.

**Que faire : installer la dernière version**, puis suivre les conseils qui vous concernent.

## Corrigées par la 1.0.9

Présentes dans la 1.0.8 et avant.

| Faiblesse | Qui, et à quelle condition | Gravité | Conseil |
|---|---|---|---|
| Un texte écrit avant une manche privée sans auteurs pouvait encore, dans la 1.0.8, s’enregistrer après elle sous le nom de la personne, quand la page ne le reconnaissait pas : texte de trois signes au plus réuni à d’autres mots, texte transformé par sa fenêtre à l’enregistrement, ou plus de 200 saisies en attente. Il est maintenant rattaché aussi à la fenêtre d’où il part | Page coupée du réseau pendant toute la manche. Le texte s’enregistrait ensuite depuis la fenêtre où il avait été tapé | Faible à moyenne | — |
| Un texte enregistré pendant une manche privée, mais arrivé au serveur juste après sa fin, se montrait aux autres au lieu de revenir à son auteur, à trois endroits : cellule d’une copie liée, sous-titres d’une vidéo, suggestion dans un document | Personne qui enregistre dans les derniers instants de la manche, avec une liaison lente | Faible | Après la mise à jour, recharger les pages restées ouvertes : une page d’avant n’annonce pas la manche |

Essais : `open-drafts`, `private-side-doors`, `document-suggestions`, `synced-table-edit`.

## Corrigées par la 1.0.8

Présentes dans la 1.0.7 et la 1.0.6. La 1.0.5 est touchée aussi, plus largement : elle n’avait encore aucune de ces deux protections.

| Faiblesse | Qui, et à quelle condition | Gravité | Conseil |
|---|---|---|---|
| Un modèle restait utilisable alors que le tableau d’où il vient ne permettait plus la copie : quand ce tableau était personnel au moment de la publication, puis rangé dans un espace, ou quand il passait d’un espace à un autre | L’auteur du modèle, et les membres de l’espace où il l’avait publié. Il faut un niveau de classification qui interdit la copie | Moyenne | Ces modèles sont suspendus dès la mise à jour. Les tableaux déjà tirés d’eux restent, parfois hors de l’espace : demander à l’auteur et aux membres. Le journal n’en garde pas toujours la trace |
| Un texte écrit avant une manche privée sans auteurs pouvait s’enregistrer après elle sous le nom de la personne | Page coupée du réseau pendant toute la manche, avec un texte resté dans un champ ou une fenêtre, ou mis en forme et en attente. Les textes simples déjà validés, eux, revenaient à leur auteur. Des cas plus rares n’ont été fermés que [par la 1.0.9](#corrigées-par-la-109) | Faible à moyenne | — |

Essais : `board-templates`, `late-private-writing`, `late-window-writing`, `open-drafts`, `missed-typing`.

## Corrigées par la 1.0.7

Présentes dans la 1.0.5 et la 1.0.6.

| Faiblesse | Qui, et à quelle condition | Gravité | Conseil |
|---|---|---|---|
| L’analyse automatique pouvait, seule, rouvrir l’IA ou les visiteurs : elle abaissait un niveau qu’elle avait posé, ou montait vers un niveau plus haut mais plus permissif. La copie, elle, restait protégée | Espace où la classification automatique est allumée, avec des niveaux qui ferment l’IA ou les visiteurs. Les liens visiteurs déjà donnés tombaient ; un nouveau redevenait possible | Moyenne | Relire le niveau des tableaux classés par l’analyse |
| Un éditeur pouvait choisir un niveau qui rouvre l’IA ou les visiteurs | Éditeur non propriétaire, dans un espace classifié. Le journal gardait le changement | Moyenne | Au journal, chercher « Niveau de classification modifié » |
| Un éditeur pouvait changer le groupe d’un objet caché par une étape masquée | Éditeur qui ne peut pas révéler. Aucun contenu n’en sortait | Faible | — |
| Des aperçus de regroupement demandés en boucle faisaient attendre les autres écritures | Éditeur, volontairement. Mesuré ici : 0,6 à 0,85 s à huit personnes | Faible | — |
| Modifier, déplacer, résoudre ou supprimer un commentaire partait sous le compte entré entre-temps dans le même navigateur | Poste partagé ; ce second compte devait lui-même avoir ce droit | Faible | — |

Essais : `board-classification-store`, `board-ai`, `outline-covers`, `desks`, `comment-account`. Le journal gagne aussi une ligne quand une restriction est levée (`lifted-restrictions`).

## Corrigées par la 1.0.6

Présentes dans la 1.0.5.

### Connexion d’organisation : associer une identité avec le seul mot de passe

- **Quoi.** Sur un compte déjà membre d’un espace à connexion d’organisation obligatoire, mais sans identité associée, le mot de passe local suffisait pour associer une identité du fournisseur.
- **Qui.** Une personne qui connaissait ce mot de passe **et** avait son propre compte chez le fournisseur : elle entrait dans l’espace à la place du membre. Sans effet sur un compte déjà associé ou tenu par l’annuaire.
- **Gravité : élevée** là où cette connexion est obligatoire ; sans objet ailleurs.
- **Correctif.** Le fournisseur certifie l’adresse même du compte, ou une personne qui administre chaque espace concerné autorise l’association, un jour au plus et pour une seule fois, avec une ligne au journal. Essais : `oidc`, `identity-removal`.
- **Conseil.** Revoir les associations faites avant la 1.0.6. Dans le doute, la personne retire la sienne dans « Mon compte », puis la refait.

### Revenir dans un espace après en avoir été retiré

- **Quoi.** Une personne qui administrait un espace pouvait ouvrir, sans la consommer, une invitation créée par quelqu’un d’autre. Retirée ensuite, elle pouvait s’en servir une fois pour revenir, comme membre ou comme invitée selon le lien, jusqu’à son échéance : 24 heures au plus.
- **Qui.** Seulement dans un espace à plusieurs administrateurs, et avec un lien gardé et encore valable. Ses propres invitations se fermaient déjà à son départ. L’administration ne revenait pas avec elle.
- **Gravité : moyenne.**
- **Correctif.** Ouvrir une invitation d’espace sans la consommer n’est possible que pour la sienne. Essai : `invitation-kept`.
- **Conseil.** Vérifier les membres et annuler les invitations en attente. Au journal, chercher une invitation utilisée par une personne après son retrait.

### Tableaux que l’administration d’un espace n’ouvre pas

- **Quoi.** Le journal, son export, plusieurs compteurs et la liste de conservation en disaient trop : quel tableau, son niveau, le motif, et le niveau trouvé par l’analyse, qui renseigne sur le contenu. Retirer du catalogue un niveau encore utilisé était refusé, ce qui révélait qu’un tableau fermé le portait.
- **Qui.** Le propriétaire et les administrateurs de l’espace, pour des tableaux dont ils ne sont pas membres.
- **Gravité : moyenne** pour le journal et l’export, faible pour le reste.
- **Correctif.** Le tableau n’y est plus nommé, seul un niveau choisi par une personne y reste, les compteurs l’ignorent, et la conservation le désigne par une référence qui n’ouvre rien. À la suppression d’un niveau, ces tableaux passent au suivant, sans perdre une restriction. Essais : `closed-board-levels`, `organization-audit`, `organization-overview`, `board-retention`.
- **Reste.** Le propriétaire de l’espace lit toujours leur nom dans la liste de conservation. La ligne d’un tableau sorti de l’espace garde son identifiant.

### Étapes masquées dans les fichiers et les copies

- **Quoi.** L’archive JSON, la sauvegarde de plusieurs tableaux, et les exports de « Tout le tableau » ou « Par zones » contenaient les étapes masquées en clair, pour tout membre. La fenêtre d’export l’annonçait. Une copie, une version rouverte ou une archive importée de nouveau **perdaient leurs masques** : le contenu se découvrait à qui on partageait ensuite ce tableau.
- **Qui.** Les membres du tableau, lecteurs compris, sauf si la copie y est réservée. Copier et rouvrir une version revenaient au propriétaire.
- **Gravité : faible.** Ce contenu arrivait déjà, et arrive encore, aux pages des membres : **masquer une étape n’est pas un contrôle d’accès**.
- **Correctif.** Le fichier d’une personne qui ne peut pas révéler part sans ce contenu, et la fenêtre le dit avant. Une copie garde ses masques. Essais : `covered-elsewhere`, `hidden-step-exports`.
- **Conseil.** Relire les masques des tableaux copiés, importés ou rouverts avant la 1.0.6. Ne rien masquer de secret.

### Poste partagé

- **Texte commencé.** Quand la session finissait sans déconnexion voulue, l’écran de connexion de l’onglet montrait les textes pas encore enregistrés, même si un autre compte était entré depuis dans un autre onglet. Ils portent maintenant leur compte et restent voilés s’il est remplacé. Essais : `hidden-writing`. **Reste** : sur un tableau ordinaire, si personne n’est entré depuis, le texte s’affiche toujours, pour être recopié.
- **Lien ou code gardé par l’onglet.** Après un changement de langue ou un « Réessayer » sur la page d’entrée, si le rechargement n’aboutissait pas, il restait dans l’historique de l’onglet, sans durée. Il s’oublie maintenant après dix minutes, ou à la fin de la session.
- **Nom tapé par un visiteur.** Il restait dans l’onglet après la déconnexion d’un compte. La déconnexion l’efface.
- **Traces d’usage.** La déconnexion laissait des identifiants de tableaux récents et des dates de lecture. Elle les efface. Essai : `account-traces`.
- **Gravité : faible.** Il faut le même navigateur sur le même poste.
- **Conseil.** Se déconnecter, puis fermer le navigateur.

### Modèles, propriété, réglages cachés

| Faiblesse | Qui | Gravité | Correctif et conseil |
|---|---|---|---|
| Un modèle publié depuis un tableau d’espace restait utilisable quand ce tableau devenait réservé | Les membres de l’espace, ou l’auteur du modèle | Moyenne | Le modèle est suspendu avec son tableau. Essai : `board-templates` |
| Deux comptes complices pouvaient se passer un tableau en boucle et chasser d’autres lignes du journal | Propriétaires successifs | Faible | Vingt transmissions par tableau et par jour. Essai : `ownership` |
| Par une requête fabriquée, un visiteur pouvait écrire dans un tableau de cellules des réglages que la 1.0.5 n’affichait pas : liens sous des mots, vues, filtres. Ils se voient après la mise à jour | Visiteur avec un lien « Peut modifier » | Faible | Depuis la 1.0.6, ces réglages sont ignorés. Lancer une fois [la commande qui les liste](../operations/runbook.md), `review-tables`, si des visiteurs pouvaient modifier avant |
