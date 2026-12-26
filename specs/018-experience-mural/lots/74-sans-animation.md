# Lot 74 · Ce que l’on fait sans droit d’animation

**But.** Retour du propriétaire sur la septième préversion (`c2e490e9`) : « Sur Mural, les visiteurs, ceux qui n’ont pas les droits d’animation, ont quand même la possibilité de présenter, de voir les votes, alors que sur l’application, non. »

1. Relever les écarts pour quatre personnes : visiteur ou membre, qui modifie ou qui lit.
2. Voir les votes terminés : page de résultats et pastilles sur le tableau.
3. Présenter sans droit d’animation, sans déplacer personne.
4. Corriger les autres écarts simples de la barre du visiteur.
5. Droits vérifiés par le serveur, un essai par refus ; ni schéma, ni nouveau pouvoir.

**Résultat.**

- **Vote.** Un bouton « Vote » en haut à droite, pour le visiteur et pour le membre qui n’anime pas. Il ouvre « Afficher la page de résultats » et « Afficher les votes », grisés tant qu’aucun vote n’est terminé. Au téléphone, il est dans le menu de l’avatar ou « Plus de commandes ». Qui anime garde « Animer › Vote ».
- **Présenter.** Un visiteur qui modifie présente sur son seul écran : les commandes du tableau disparaissent, une barre en bas donne précédent, suivant, réactions, plein écran et « Terminer ». Ni la vue des autres, ni une présentation commune, ni un vote en cours ne bougent.
- **Commentaire.** L’outil rejoint la barre du visiteur, raccourci C, si le lien permet de commenter. Il ouvre les commentaires du post-it touché ensuite.

Code : voir « Sans droit d’animation » dans la [carte du code](../carte-du-code.md).

## Écarts relevés dans l’application, avant ce lot

Observés à 1440 et 390 px, par quatre pages ouvertes. « Mural » vient de la vidéo du propriétaire, un visiteur avec un lien de modification ; elle ne montre pas les trois autres personnes.

| Élément | Mural | Visiteur qui modifie | Visiteur qui lit | Membre qui modifie | Membre qui lit |
|---|---|---|---|---|---|
| Vote, en haut | Oui | Absent → **ajouté** | Absent → **ajouté** | Seulement dans Réglages › Atelier → **ajouté** | Absent → **ajouté** |
| Présenter | Oui | Absent → **ajouté** | Absent, laissé | Présent, avec « Faire suivre » | Présent, pour soi |
| Commentaires | Oui | Par post-it seulement ; outil **ajouté** | Absent, laissé | Présent | Présent |
| Personnes | Oui | Présent | Absent, règle de confidentialité | Présent | Présent |
| Aide, avatar, créer un compte | Oui | Présents | Présents | Présents | Présents |
| Annuler, rétablir | Oui | Présents ; rétablir absent de la barre à 390 px | Sans objet | Présents | Sans objet |
| Modèles, dans la barre d’outils | Oui | Absent, laissé | Sans objet | Présent | Sans objet |
| Autres outils de création | Oui | Présents | Sans objet | Présents | Sans objet |
| Animer | Non | Non | Non | Non | Non |

## Écarts laissés, avec un conseil

1. **Modèles pour un visiteur.** Une pose crée en un geste des types d’objets et un volume que la commande des visiteurs refuse en partie. Conseil : un lot à part, limité aux modèles livrés avec Canevif.
2. **Panneau de tous les commentaires pour un visiteur.** Il montrerait des noms et des fils que le lien ne donne pas aujourd’hui. Conseil : décider d’abord quels fils un visiteur peut lire.
3. **« Faire suivre » d’un membre qui modifie sans animer.** Ce droit existait avant ce lot. Conseil : confirmer s’il doit rester ouvert à tous les éditeurs.

## Décisions prises en autonomie

| Choix | Raison | Revenir |
|---|---|---|
| La présentation d’un visiteur reste sur son écran | La documentation publique lue ne dit pas si présenter invite les autres | Passer par la présentation commune, avec un droit |
| Une étape masquée manque à la liste, sans « étape masquée » à sa place | Rien ne doit en annoncer le contenu | `visitor-presentation.mjs` |
| Ni titre personnalisé ni consigne d’étape pour un visiteur | Ces textes du plan ne lui étaient pas transmis ; il lit le nom de la zone | `visitorDeck` |
| Un lien en lecture voit les votes terminés, mais ne présente pas | Même lecture qu’un membre lecteur ; la consigne réserve Présenter à qui modifie | `votesBoard` |
| Tout est refusé pendant le mode privé | Même règle que les autres gestes d’un visiteur | `requireVisitorTurn` |
| Pas d’export pour un visiteur | La documentation n’en montre pas | `textOf` dans `VotingResults` |
| Dès qu’une étape est masquée, un visiteur ne lit plus le nombre de votants, et les objets supprimés sortent du classement | Comparés, ces nombres diraient qu’un contenu masqué a reçu des voix | `visibleTotals` |
| L’avertissement « à un ou deux votants » s’affiche aussi quand ce nombre n’est pas donné | Mieux vaut prévenir à tort | `VotingResults` |

La même règle s’applique maintenant aux totaux envoyés au visiteur à la fin d’un vote qu’il a suivi : ils comptaient jusqu’ici les voix d’un contenu masqué.

## Limites

- **Sources.** `support.mural.co` refuse la lecture automatique. Restent les leçons publiques : [vote](https://learning.mural.co/lessons/prioritize-decisions-with-voting-sessions), [présenter](https://learning.mural.co/lessons/presenting-in-murals), [plan](https://learning.mural.co/lessons/present-and-organize-with-outlines). Elles disent que tous les participants voient la page de résultats. Elles ne disent rien de l’export, ni des visiteurs, ni de qui ne fait que lire.
- Un lien en lecture ne reçoit pas le signal des votes : ce qu’il affiche se relit toutes les 20 secondes, et son menu à chaque ouverture.
- Avec une étape masquée, un classement de plus de 100 objets ne dit pas au visiteur combien d’autres ont reçu des voix.
- Pendant des groupes de travail, le refus de la présentation est écrit mais n’a pas d’essai propre à ce lot.
- Si la contribution des visiteurs est coupée sur le serveur, un lien en lecture n’a pas non plus le menu « Vote ».

## Preuves, le 24 décembre 2026

- **Navigateur.** Quatorze fichiers (ce lot, votes, visiteurs, présentation, commentaires, connecteurs, dernière vue). Chromium : 142 essais passés sur 142. Firefox : 141 ; le dernier a révélé un vrai défaut, un appui long sur C rallumait l’outil Commentaire. Corrigé, puis le fichier du lot rejoué sur les trois moteurs. WebKit : 140 ; les deux autres, sur les commentaires, ont dépassé leur délai sous la charge et passent seuls.
- **Un membre et un visiteur ensemble**, à 1440 et 390 px. Menu « Vote », page de résultats et présentation lus aussi en anglais ; contraste contrôlé sur la page de résultats, une date trop pâle corrigée.
- **Suite produit.** 3 613 essais passés, 67 ignorés ; trois essais de durée ou de relais ont échoué sous la charge et passent seuls. Elle date d’avant la correction de la touche C, qui ne touche que la page.
- **Refus vérifiés sur le serveur** : lien en lecture, expiré, retiré, autre portée, autre tableau, mode privé, vote en cours, étape masquée.
- **Relecture de sécurité indépendante.** Aucun point bloquant, deux importants (nombre de voix d’un contenu masqué, coût d’un grand plan) et quatre mineurs, tous corrigés. Les corrections n’ont pas eu de seconde relecture. Restent sans essai propre : contribution coupée par l’organisation, sous-groupes actifs, quota dépassé, membre lecteur ou commentateur.
