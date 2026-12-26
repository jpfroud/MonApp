# Lot 61 · Recette à plusieurs, accueil et téléphone, à la place du propriétaire

**But.** Demande du propriétaire, 23 décembre 2026 : « Là je vais plus faire de recette, à toi de tester et continuer ». Tâche T76.

1. **Jouer** les parties 3, 4, 6 et 7 de [la recette](../../../docs/quality/recette-proprietaire.md), avec trois navigateurs : propriétaire, membre, visiteur. Lire la CI ne suffit pas : regarder les trois écrans au même moment.
2. **Un atelier complet d’une heure, joué en accéléré** à trois : accueil des participants, consignes, mode privé, révélation, regroupement, vote, résultats, présentation suivie, export, fermeture du lien. Puis avec 250 ms de délai (`SLOW`).
3. **Accidents** : page rechargée, réseau coupé puis revenu, deux onglets, droit retiré en plein travail, session expirée, serveur redémarré. Rien de perdu sans le dire, message compréhensible.
4. **Accueil, compte, espace, administration**, sous connexion d’entreprise imitée aussi ; administration générale installée sur une base d’essai.
5. **Téléphone et tablette** (390 et 820 px, au doigt) : rejoindre, écrire, voter, commenter, présenter.
6. **Corriger** par ordre de gêne, un essai par défaut. Relecture de sécurité dès qu’un droit, un contenu privé ou un visiteur est touché.

**Hors du lot.** Édition seule du tableau (lot 60) ; écarts déjà listés (62) ; charge (63).

## Trouvé et corrigé

| Gêne | Correction | Essai |
|---|---|---|
| Réseau perdu : la page restait « En direct » plus de dix secondes, sans rien dire, chez le membre comme chez le visiteur | Le signal du navigateur met la page hors ligne aussitôt ; elle repart dès le retour du réseau | `together-accidents` |
| Une personne qui vient d’accepter l’invitation manquait dans **Membres**, et le journal montrait son identifiant technique | La liste se relit en revenant à **Membres** ou au **Journal d’audit** | `administration` |
| Deux personnes présentes pouvaient porter la même couleur (44 % des ateliers à trois) | Couleur choisie hors de celles déjà présentes, douze teintes | `presence-colors.test` |
| Session finie ailleurs : page de connexion sans un mot | « Votre session est terminée. Reconnectez-vous pour continuer. » | `together-accidents` |
| Réseau coupé pendant le renouvellement d’une session : la page déconnectait à tort | Elle attend le réseau ; une session vraiment retirée reste refusée au retour | `together-accidents` |
| Visiteur : texte tapé avant une coupure, à recopier à la main | **Remettre dans l’objet**, proposé seulement si personne n’a changé cet objet | `together-accidents` |
| « Vote terminé » couvrait le titre de l’étape chez qui suit une présentation | Le bandeau attend la fin de la présentation | `together-accidents` |
| Une invitation employée restait « en attente » dans **Partager** ouvert | La liste se relit quand une personne entre | `together-accidents` |
| L’espace choisi portait deux coches dans son menu | Une seule | Regardé à l’écran |

**Joué et regardé.** Parties 3, 4, 6 et 7 à trois navigateurs ; atelier entier, puis rejoué avec 250 ms, sans l’export ; accidents du point 3 ; accueil, compte, espace et administration sous connexion d’entreprise imitée ; administration générale installée sur une base d’essai ; 390 et 820 px au doigt : rejoindre, écrire, commenter, voter, suivre une présentation, la mener depuis le téléphone.

**Limites**

- Téléphone et tablette imités par Chromium : ni vrai appareil, ni clavier d’écran.
- Si le réseau reste annoncé présent mais ne passe plus, la page l’apprend toujours tard : le navigateur n’en dit rien.
- Connexion d’entreprise jouée sans la rendre obligatoire dans l’espace.
- La couleur d’un visiteur peut changer à son arrivée ou à une reconnexion, pour rester distincte.

**Vu, hors du lot**

- Fermer **Partager** laisse les raccourcis du tableau muets jusqu’au prochain clic (lot 60).
- Le visiteur ne contribue pas en mode privé ; après la révélation, sa phrase en cours ne se voit chez les autres qu’une fois terminée (lot 62).

## Décisions prises en autonomie

| Choix | Écarté | Pourquoi |
|---|---|---|
| Sous connexion d’entreprise, la personne invitée se connecte puis rouvre son lien : gardé | Reprendre l’invitation seule après la connexion | Règle écrite dans [l’installation](../../../docs/operations/sso-installation.md) : le lien ne passe pas par le fournisseur. **À décider par le propriétaire** : c’est la plus grosse gêne qui reste à l’entrée |
| Pastilles et outil de commentaire absents pendant une présentation commune : gardés | Les montrer à qui ne l’a pas rejointe | Règle PC4 des [pastilles](../../001-tableau-collaboratif/canvas-comment-pins.md), déjà essayée |
| Le visiteur remet son texte par un bouton | Le renvoyer seul au retour du réseau | L’objet a pu changer ; la personne choisit |
| Un objet mis en forme ou surligné ne propose pas la remise | Écraser la mise en forme | Le serveur refuse, et le travail d’un membre se perdrait |
| Se déconnecter dans un autre onglet efface la saisie en cours : gardé | La garder | Effacement voulu sur un poste partagé |

## Contrôles

- `together-accidents` : 8 essais, trois moteurs. Parcours voisins (session, visiteur, vote, commentaires, administration) sous Chromium. Suite de navigateur entière laissée à la CI.
- Suite produit : 3 339 passés, 67 ignorés, **2 échecs déjà présents sur la branche sans ce lot** (`export-choice`, `oidc`) : essais restés sur l’ancienne taille du PNG et l’ancienne réponse des salons, changées au lot 62.
- Trois relectures de sécurité ; leurs défauts sont corrigés. La toute dernière correction, un essai resté sans réponse hors ligne, est essayée mais pas relue.
