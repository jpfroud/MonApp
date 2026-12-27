# Lot 98 · T121 — Les défauts connus qui restent

**But.** Pour la 1.0.3 : corriger ce que le guide et les fiches 90 à 97 annonçaient encore. Un croquis d’abord, puis « Rétablir », puis les mots anglais, puis le reste.

## Corrigé, avec un essai qui échoue sans le correctif

| Défaut | Cause | Maintenant | Essai |
|---|---|---|---|
| **Croquis perdu** quand une manche privée commence | Le croquis se fermait avec ses traits | Chaque trait nouveau, celui sous le doigt compris, devient un dessin privé, à sa place. Sans auteurs, l’ensemble se pose ailleurs. Le croquis déjà commun ne bouge pas | `sketch-kept`, `sketch-as-drawings` |
| Croquis enregistré juste après le début de la manche, refusé : perdu | Même cause | Dessins privés aussi | `sketch-kept` |
| **Croquis perdu à la coupure**, ou si quelqu’un touche au post-it. Pas connu avant ce lot | Même cause | La page garde les traits et propose « Poser mon dessin » | `sketch-kept` |
| Quitter le tableau avec un croquis ouvert : perdu sans avertissement | Le départ ne comptait pas le croquis | La page le retient et le dit | `sketch-kept` |
| Dessin privé jamais enregistré quand la manche finit : perdu, sans message visible | Il n’était que compté, dans une barre qui ne paraissait pas | Même proposition | `sketch-kept` |
| **« Rétablir »** : une copie changée de type revient dans son type d’avant | La copie revient sous un autre identifiant, et la preuve vise l’ancien | Le même choix se refait à neuf | `history-after-return` |
| **Deux cellules écrites de suite et refusées : la première se perdait sans un mot.** Pas connu avant ce lot | Reprise pendant que la seconde était en route, elle se croyait enregistrée | Les deux textes reviennent dans une fenêtre, à copier | `table-cell-text-bar` |
| Texte de cellule refusé, laissé dans un message qui s’efface | – | Fenêtre à copier | Même parcours |
| Note double-cliquée pendant un enregistrement : l’espace du début avalée | Le double-clic était ignoré | La note s’ouvre dès la réponse, avec toute la frappe | `typing-burst` |
| Outil glissé depuis la barre qui ne pose rien (T113) | Le tableau reprend le curseur et annule le geste : reproduit en l’imposant | Le geste continue ; Échap ou un raccourci l’abandonne toujours | `drag-from-toolbar` |
| Molette sans effet sur la ligne entre deux rangées | Cette ligne n’était pas comptée dans le tableau | Elle avance | `table-cell-text-bar` |
| Neige non chargée : jamais redemandée | – | Redemandée au retour du réseau, sinon toutes les 30 s | `snow` |
| « Objet relié créé », muet chez un visiteur | Aucune zone d’annonce | Dit au lecteur d’écran | `visitor-tools` |
| « Étape masquée » en français sur la petite image d’un tableau | Texte du serveur, non traduit | Traduit | `languages-previews` |

**Mots.** En anglais, un post-it s’appelle partout « sticky note » ; en français, partout « post-it » (environ 140 textes). « Note » ne reste que pour le texte du présentateur, une appréciation et la remarque d’un diagramme. Trouvé en relisant : l’aperçu d’un diagramme de séquence disait « 1 rating » pour une remarque. `sticky-vocabulary` relit tout le catalogue à chaque passe.

## « Rétablir » sous Firefox

La fiche 97 le décrit ainsi : copie d’un objet dont on a changé le type. Il ne dépend pas du navigateur : un post-it **en gras**, copié, collé puis changé en losange le déclenche à chaque fois sous Chromium. Une copie sans mise en forme, ou faite avec `Ctrl+D`, garde son identifiant et n’était pas touchée.

## Reste, et pourquoi

- **Verrou en deux écritures et coupure de plus de dix secondes** : un message le dit déjà. Le remède est une seule écriture au serveur, donc une commande nouvelle et sa relecture.
- **Copie d’un tableau de cellules supprimée puis remise** : la duplication ne s’annule plus. Supprimer la copie suffit ; le remède touche la preuve gardée par le serveur.
- **Page restée ouverte sur « Canevif est hors ligne »** : « Réessayer » perd une invitation portée par l’adresse. La page n’a pas de script, et un lien ne peut pas garder cette partie de l’adresse. Actualiser la page la garde.
- **Zone étirée pendant une coupure**, **geste d’un visiteur pendant une coupure**, **aperçu d’un geste interrompu** : rien d’enregistré ne se perd. Choix d’origine.
- **Visiteur qui recharge pendant sa frappe** : son texte n’est pas gardé sur l’appareil, par choix de confidentialité.
- **Invitation rouverte depuis un autre navigateur** : le serveur ne garde pas l’invitation consommée ; schéma figé.
- **Premier affichage de 5 000 objets**, PowerPoint modifiable, Visio et Mermaid : ce sont des chantiers, pas des corrections.
- **Page figée une fois sous WebKit** (T106), **retour en arrière bref sans coupure**, **emoji sous Firefox**, **branche écartée** : vus une fois, cause non établie.
- **Recherche de quatre mots à ligature**, **milliers sans espace**, **messages de démarrage en anglais** : gêne faible.
- **Page très en retard qui se reconnecte plusieurs fois** : rien ne se perd ; le remède touche les limites du serveur.
- **Pendant la mise à jour à plusieurs pods**, une page anglaise peut montrer quelques messages en français : plus de messages sont concernés cette fois, pour la même demi-minute.

## Décisions prises en autonomie

| Choix | Autres options | Raison, retour en arrière |
|---|---|---|
| Les traits deviennent des dessins privés | Garder le croquis dans la page jusqu’à la fin | Le serveur les garde : un rechargement ne les perd pas. Retour : `leftSketch`, `src/App.tsx` |
| Un trait effacé pendant ce croquis ne l’est pas du croquis commun | Refaire l’effacement après la manche | Effacer change ce que tous voient, pendant une manche |
| « Post-it » aussi dans les messages français du serveur | L’anglais seulement | Le lot 94 avait tranché ce mot ; deux mots pour un objet gênent |

## Contrôles

- `pnpm check`, construction et catalogue des textes : passés.
- **Chromium** : 61 fichiers touchés et trois voisins, 551 réussis, 14 échecs, 2 ignorés. Douze cherchaient les anciens mots ; les deux autres étaient de nouveaux essais, dont un a montré une vraie perte (la fenêtre de rendu vidait la cellule refusée). Tous corrigés ; les 14 fichiers revus ensuite : 76 sur 76.
- **Firefox et WebKit** : douze fichiers, 145 réussis et 144 sur 145. Le dernier, la sonde d’un nouvel essai, corrigé et rejoué sous les trois moteurs. Les autres fichiers dont seuls les mots changent n’ont été joués que sous Chromium.
- **Suite produit** sur PostgreSQL, 4 008 essais : 3 941 réussis, 58 ignorés, cinq écarts attendus. Quatre autres : un ancien mot, corrigé, et trois délais dépassés pendant que les parcours tournaient à côté ; rejoués seuls, réussis.
- **Écrans regardés** : traits privés à 1440 px, dessin gardé à 1440 et 390 px.
- **Relecture** par un agent neuf, orientée sécurité : aucun bloquant, un important (une frappe pouvait aller dans la mauvaise note, introduit par ce lot) et cinq mineurs, tous corrigés. Ces corrections n’ont pas été relues.
- **CI**, passe `52138399632` : `sticky-palette:40` rouge, régression de ce lot. Un raccourci tapé pendant le glisser ne l’abandonnait plus. Corrigé, rejoué sous les trois moteurs.

## Pas prouvé

- La suite navigateur entière : laissée à la CI.
- T113 : la cause est reproduite en l’imposant ; l’échec d’origine, vu une fois, ne l’a pas été.
- Accès retiré pendant un croquis (message seul) et coupure de plus de 32 secondes entre deux cellules refusées : corrigés sans essai propre.
- Vrai téléphone, vrai Safari, vrai lecteur d’écran. **Une relecture humaine reste à faire**, surtout le mode privé.
