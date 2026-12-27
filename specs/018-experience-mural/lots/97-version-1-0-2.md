# Lot 97 · Préparer la 1.0.2

**But.** Tâche T120. Réunir les lots 90 (suite), 92, 93, 94, 95 et 96, les relire ensemble, puis geler la 1.0.2 avec la rigueur de la [1.0.1](91-version-1-0-1-gel.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Gelée sur `0567ef75`, prête au bouton du propriétaire dès que la tête de la PR nº 15 est verte et fusionnée.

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

- **Au hasard**, 100 à 200 gestes par parcours : 104 parcours, graines 2001 à 2012, 2101 à 2116, 2201 à 2208 (Firefox et WebKit) et 2301 à 2306, ces dernières sur le code publié, sans écart. Ailleurs, écarts sans perte : hauteur d’un texte importé réajustée, étiquette « dernier éditeur » (corrigée), changement de type d’une copie, une réponse de 1,2 s sous WebKit.
- **À plusieurs**, quatre pages, deux pods, trente tours : 62 parties, graines 801 à 809, 901 à 940, 805 et 921 rejouées, 1001 à 1010 sur le code publié. Une perte trouvée et corrigée (graine 921). Deux parties du dernier groupe à lire : 1002 ne s’est pas jouée, un fichier de la page visiteur n’étant pas venu pendant que d’autres essais créaient des réseaux Docker (cause probable, non prouvée ; la page proposait « Réessayer ») ; 1006, défaut connu de l’espace tapée avant que la note s’ouvre.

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

## Second gel, `0567ef75`

- Passe `52101799069`, **verte entière du premier coup** : 3 000 parcours sous Chromium, 2 961 sous Firefox, 2 963 sous WebKit ; serveur, 3 976 réussis et cinq écarts attendus.
- Image `sha256:d409d2d10ad4c09aa6c8ed87c8734c10b431fdeabb9ed6ea05fd9a0846056df1`, passe `52101820074`.
- **Failles.** CVE-2026-146838 seule, couverte par EXC-06. L’image de PostgreSQL n’a pas changé : EXC-07 s’applique telle quelle ; la surveillance du 27 décembre est verte.

| Depuis | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| 1.0.1, ligne à coller, retour et reprise | Réussi | Réussi | Réussi, 0 refus |
| 1.0.1, `-MettreAJour`, retour et reprise | Réussi | Réussi | Réussi, 0 refus |
| 1.0.1, tables comparées à chaque passage | 211 identiques | 228 identiques | 228 identiques |
| Plus longue attente à la mise à jour | environ 15 s | 7 à 23 s | 0,3 s |
| 1.0.0, `-MettreAJour`, retour et reprise | Réussi | – | – |
| `17b1daa`, ligne à coller, retour et reprise | Réussi | – | – |
| `4b48470`, `17b1daa`, 1.0.2, effacement, retour | Réussi, sans `17b1daa` | Réussi | Réussi |

Aussi réussis : installation neuve, page restée ouverte pendant la mise à jour et le retour, clic droit, HTTPS, connexion d’organisation imitée, commandes OpenShift imitées. L’image du premier gel, même application, avait passé les mêmes essais depuis la 1.0.1.

**Pas prouvé.** Vrai Windows avec Docker Desktop, vrai OpenShift, plusieurs nœuds, vrais Safari et téléphone. 120 personnes avec pannes : pas rejoué. **Une relecture humaine reste à faire**, surtout droits, mode privé et concurrence.

## Ordre des gestes du propriétaire

1. PR nº 15, **CI Success** verte : **Create a merge commit**. Jamais « Squash » : le commit gelé ne serait plus dans l’histoire de `main`, et le bouton refuserait.
2. Aussitôt après, sans fusionner autre chose : **Actions**, **Publier une version**, branche `main`.
