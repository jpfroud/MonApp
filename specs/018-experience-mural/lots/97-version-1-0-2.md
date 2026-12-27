# Lot 97 · Préparer la 1.0.2

**But.** Tâche T120. Réunir les lots 90 (suite), 92, 93, 94, 95 et 96, les relire ensemble, puis geler la 1.0.2 avec la rigueur de la [1.0.1](91-version-1-0-1-gel.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Gelée sur `0567ef75`, second gel, contrôles en cours.

## Relecture de l’ensemble

Trois agents neufs en lecture seule (produit, sécurité, concurrence) sur `2949aa14..a6f175b2`, un quatrième sur les corrections, un cinquième sur le lot 95, un sixième sur le lot 94 réuni aux autres. Aucun bloquant.

| Corrigé | Cause | Essai qui échoue sans le correctif |
|---|---|---|
| **Texte perdu** : écrit sans savoir qu’une manche privée avait commencé, refusé, puis note supprimée par quelqu’un d’autre avant que la page l’apprenne | L’objet absent faisait sortir sans rendre le texte. Déjà dans la 1.0.1 | `private-workshop` |
| Étiquette de liaison en cours de frappe quand une manche commence : perdue | Le panneau se fermait, et son enregistrement était refusé sans rendre le texte. Déjà dans la 1.0.1 | `mind-map-building` |
| Zone étirée quand la liaison tombe : elle revenait à sa taille, avec un refus | Le lâcher envoyait toujours un lot de zone | `cut-while-dragging` |
| Une recherche de 23 signes pouvait en produire 81 à la suite | Le nombre de graphies se multipliait par mot. Borné à 32 mots en tout : quatre fois le pire cas de la 1.0.1, au lieu de 81 | `library-search.test` |
| Session refusée et illisible : la liste des tableaux, espaces et salons restait à l’écran | La relecture en échec n’effaçait rien et n’avait pas de délai | `account-sessions` |
| « Vous avez quitté l’espace » remplacé par « Cet espace n’est pas accessible » après une invitation | L’espace de l’invitation restait retenu | `home-rooms` |
| « Se connecter » sans effet quand le serveur accepte sans répondre | Le bouton attendait la fin de la lecture | `server-unreachable` |
| Étiquette « dernier éditeur » d’une flèche supprimée puis remise | Relue seulement pour les notes, textes et formes | `every-last-editor` |

Hypothèse écartée en lisant le serveur : une étape ancienne n’écrase pas la couleur ou la mise en forme choisie depuis par une autre personne, car les valeurs sont comparées. La place et la taille, elles, s’annulent toujours sans regarder qui les a changées : c’est le choix d’origine, vérifié sur la 1.0.1.

## Bancs, graines nouvelles

- **Au hasard**, 100 à 200 gestes par parcours : voir « Résultat des bancs ».
- **À plusieurs**, quatre pages, deux pods, trente tours.

Trois défauts des bancs eux-mêmes, corrigés sans rien relâcher : un geste commencé dans une manche était jugé sur la manche suivante ; la touche « l » du robot partait dans une note encore choisie ; un trait droit écrit avec ou sans ses deux points comptait pour deux traits différents.

## Passe `52084628509`, tête `a6f175b2`

Deux échecs, un par moteur, sur 8 868 parcours réussis.

- `stalled-server:126`, WebKit : **cause établie, l’essai**. Sur la machine lente de la CI, il garde le serveur calé 22 s ; au-delà de 20 s sans réponse, la page coupe d’elle-même la liaison, comme prévu. La pause court maintenant pendant le geste ; mêmes 200 gestes, mêmes exigences.
- `reaction-pills:39`, Firefox : **cause établie, l’essai**, voir plus bas.

## Premier gel, `91b35c9f`, défait

Passe `52094298307`, rouge sur quatre essais, tous en cause eux-mêmes. L’application n’a pas changé entre les deux gels.

- `inbox:14` et `languages-objects:109`, trois moteurs : ils cherchaient « Note » et « Add notes in bulk », devenus « Post-it » et « Add sticky notes in bulk » avec le lot 94.
- `reaction-pills:39`, Firefox, deux passes de suite : il suivait l’essai au hasard dans le même navigateur. `Ctrl` et la molette, hors du canevas, y changent le zoom de Firefox lui-même, qui le garde pour tout le site : l’essai suivant visait à côté. Reproduit à chaque fois ; 60 répétitions seul, toutes réussies. L’essai au hasard remet maintenant le zoom et le vérifie.
- `facilitation-live:162`, WebKit : le contraste était mesuré pendant le fondu de 0,16 s de la fenêtre. Prouvé en ralentissant ce fondu. L’essai attend maintenant sa fin.

## Reste

- **Se perd** : les traits d’un croquis pas encore enregistré quand une manche commence. Déjà dans la 1.0.1, écrit dans le guide.

- Le lot de gestes d’une page très en retard peut fermer et rouvrir la liaison à chaque refus. Avec deux gels du serveur de 12 s et un réseau à 5 s de retard, la page a mis plus d’une minute à revenir (graine 805). Rien ne s’est perdu.
- Copie d’un tableau de cellules supprimée puis remise : la duplication ne s’annule plus.
- Verrou en deux écritures et coupure de plus de 10 s : l’objet peut rester déverrouillé, avec un message.
- Recherche de quatre mots à ligature ou plus : les derniers ne se cherchent que tels qu’ils sont écrits.
- Pendant la mise à jour à plusieurs pods, une page anglaise peut montrer quelques messages en français.
- Copie d’un objet dont on a changé le type : tout annuler puis tout rétablir la remet dans son type d’avant, avec un message. Cause : la copie remise porte un nouvel identifiant, et la preuve du changement vise l’ancien.
- Emoji sous Firefox : un très long texte d’emojis peut couper ses lignes autrement avant et après un rechargement. Vu une fois.
- Neige qui n’a pas pu se charger : elle ne se redemande qu’en rechargeant la page.
- Brouillon rendu à un visiteur : à copier, sans bouton pour le remettre dans sa note.
- `followPlacement` n’a pas la garde `touched` à trois de ses appels : aucun effet nuisible trouvé.
