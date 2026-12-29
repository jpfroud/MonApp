# Lot 128 · T157 — La fin du chantier des ateliers (1.0.6)

**But.** Traiter les onze points que le [lot 115](115-ateliers.md) laissait, relevés par les enquêtes E et K sur `7ae1d12c` et rejoués ici sur `0798d334`.

**État.** Fait, fusionné le 29 décembre 2026 avec `8cd0209e` et poussé pour la 1.0.6.

## Corrigé

| Point | Ce qui change |
|---|---|
| E16 | Un navigateur garde une visite par lien, huit au plus. Un second lien ne ferme plus le premier, et chaque onglet se recharge sur le sien. |
| E40 | Accès fermé pendant la visite : la page demande au serveur ce que le lien exige. Elle offre le champ de la nouvelle phrase, le retour, ou dit que le lien est retiré. |
| E57, reste | Étape masquée pendant la frappe d’une cellule : le début s’enregistre, la phrase entière revient à son auteur. La fin disparaissait sans un mot. |
| E56 | Un clavier qui rétrécit la page laisse la note neuve entre les barres ; la vue d’avant revient à la fin. |
| E55 | Écran bas, téléphone couché compris : la barre d’outils ne couvre plus le texte de la bande du vote ou du mode privé. |
| K30 | « Couper les réactions des participants », depuis l’avatar de qui anime. Le bouton « Réagir » des autres le dit ; visiteurs compris. La commande de chacun s’appelle « Couper les réactions sur mon écran ». |
| K10 | Plusieurs objets choisis : une étape du plan pour chacun, dans l’ordre de lecture, au clic droit et dans le volet. Ou une zone autour d’eux : elle se crée aussitôt, sans la fenêtre en deux temps, et son titre se tape dans le plan. |

## Non reproduits, sans correction

- **E39** : étiquette, nom de bibliothèque et de modèle en cours de frappe au début du mode privé. Le champ se ferme, la phrase entière est rendue (garde commun des saisies, lots 100 et 102).
- **E57**, autres champs : étiquette, libellé de ligne, commentaire. Rien ne part sur le tableau commun.
- **E62** : post-it verrouillé pendant la frappe. Le texte revient entier, suite comprise (lot 116).
- **E63** : passage en lecture avec le post-it ou le crayon : l’outil redevient « Sélection ». « Déplacer la vue » ne reste que si la personne l’avait choisi.
- **E66** : 18 manches lancées pendant la frappe d’un post-it neuf, processeur ralenti 5 et 8 fois, six cadences, Chromium. Aucune lettre perdue.

## Preuves

- Parcours `workshop-ends` (E55, E56, E57, K10, K30) et `visitor-workshop` (E16, E40) : huit essais rouges sur `0798d334`, verts avec les corrections, sous Chromium, Firefox et WebKit. Deux autres, venus des relectures, rouges quand leur garde est retirée.
- Produit : `visitor-links` (huit visites, témoin d’un lien présenté pour un autre, départ, vérification sans visite), `follow-control`, `live-workshops` et `visitor-presence` (réactions coupées, refus, redémarrage, visiteurs), table des droits en direct.

## Contrôles sur la tête fusionnée avec `173ab63d`

- Suite produit entière : 4 265 essais, 4 200 verts, 58 ignorés, 7 rouges : les cinq écarts attendus de PostgreSQL, et deux essais qui fixaient l’ancienne visite unique (`activity-audience-runtime`, `pod-visits`). Accordés, puis verts, joués seuls avec `pod-beyond` ; la suite entière n’a pas été relancée.
- `pod-visits` : deux liens dans un navigateur, chaque page sur sa visite, relayée ou non.
- Parcours sous les trois moteurs : `workshop-ends` (7), `visitor-workshop`, `visitor-links`, `people-follow`, `board-facilitators`, `outline-add` et `far-placement` (41). Avant la fusion et les corrections : 246 autres sous Chromium.
- Écrans regardés à 1440 et 390 px : retour au tableau et menu de son avatar ; à 1440 px seulement, le menu du plan.

- Complément K10 et K30, relu à son tour : aucun bloquant. Corrigés : zone emboîtée jamais ajoutée au plan, coupure ou droit perdu passé sous silence, titre qui prenait le clavier à qui écrit ailleurs ou s’ouvrait plus tard. Avant ces corrections : `selection-to-outline`, `workshop-ends`, `people-follow` et `outline-add` verts sous les trois moteurs (29), aide, plan et réglages sous Chromium (45). Suite produit entière non relancée.

- Avant l’envoi, sur `8cd0209e` fusionné : 76 parcours verts sous chacun des trois moteurs (dix fichiers), 361 essais produit ciblés, 358 verts et 3 ignorés. Suite entière laissée à la CI.

## Relectures

Deux agents neufs en lecture seule, produit et sécurité : aucun bloquant. Corrigés : part de mémoire d’une visite contournable en omettant son ancien témoin ; visiteur resté « réactions coupées » après le départ de qui anime, ou jamais prévenu après un redémarrage ; « Fermer la visite » qui proposait de revenir ; vue déplacée après avoir écrit dans un objet du bas de l’écran ; visite suspendue qui perdait son témoin ; témoins inventés sans borne ; vérification à part dans les limites et comprise d’un serveur antérieur ; phrase d’une cellule rendue deux fois ; compte des étapes ajoutées, arrêt en cours dit, cent objets au plus.

Seconde relecture, sur ces corrections : aucun bloquant. Corrigés : même texte refusé plus tard et avalé ; visite d’un serveur antérieur qui gardait une place ; objets en attente et arrêt en cours dits ; visiteurs prévenus dans tous les départs ; passer d’un objet à l’autre sans fermer le clavier. Accepté : dans un mélange de versions, une visite ouverte par l’ancien serveur peut se fermer une fois ; rouvrir ou ressaisir la phrase suffit. La part de mémoire est essayée sur la fonction qui la choisit, pas à travers une lecture lente.

## Décisions prises en autonomie

- **Un témoin par lien (E16)** : `__Host-canevif_visitor_<lien>`, mêmes protections. Le témoin sans lien répète celui de la dernière visite : une page ouverte avant la mise à jour et un retour à la version précédente s’en servent. La page nomme son lien par l’en-tête existant, et par un sous-protocole pour la liaison en direct. Le serveur vérifie toujours que la visite appartient au lien nommé. Huit au plus, car l’en-tête d’une demande est limité ; la plus ancienne rend sa place. Conséquence : passer d’un lien à l’autre ne libère plus la place du premier avant sept jours, ou « Fermer la visite ». Revenir : n’écrire que le témoin sans lien.
- **Lien gardé en mémoire (E40)** : la page garde l’adresse du lien dans sa mémoire seule, ni dans l’adresse, ni dans le navigateur. Après « Fermer la visite » ou un rechargement, il faut rouvrir le lien reçu. Écarté : le garder dans l’onglet, lisible par qui reprend le poste.
- **Réactions coupées pour les participants (K30)** : même règle que « Masquer les curseurs des participants ». Qui anime garde les siennes, confettis compris ; le réglage survit à un redémarrage et se lève trente secondes après le départ de la dernière personne qui anime. La référence du dépôt ne décrit que la coupure pour soi, qui reste (A-54.6). Revenir : retirer `reaction-policy`.
- **Plan depuis plusieurs objets (K10)** : détail donné par le pilotage après la première livraison, le clic suffit dans Mural et l’on renomme après. Le titre tapé nomme l’étape ; la zone garde le sien sur le tableau. La fenêtre reste pour des objets déjà rangés dans une zone, dont elle fait une zone de premier niveau (le plan ne prend pas une zone emboîtée), et pour un serveur sans gestes de zone ; ses essais s’y jouent désormais. Une étape par objet est offerte en plus. Une liaison n’est pas une étape. Les ajouts se suivent, un envoi chacun.
- **Essais modifiés** : `people-follow` et `board-facilitators` suivent la commande nouvelle et le libellé du lot 115, déjà rouge avant ce lot ; six essais produit fixaient la visite ou le témoin unique (`visitor-links`, deux fois, `visitor-password-race`, `organization-visitor-policy`, `activity-audience-runtime`, `pod-visits`), et `visitor-workshop` son message.

## Reste

- Retour à la version précédente : elle ne lit que la dernière visite. Les autres onglets se ferment ; rouvrir le lien.
- Cellule interrompue au clavier d’un téléphone : la suite n’est pas recueillie, la composition n’annonce pas ses touches.
- « Fermer la visite » ne ferme que celle de l’onglet ; pas de commande pour toutes.
- Refus tardif d’une cellule interrompue (texte rendu une fois) : corrigé sans essai.

- E56 sur un vrai téléphone : le parcours rétrécit la page, comme Firefox pour Android. Safari et Chrome posent le clavier par-dessus ; la note s’y pose déjà dans la moitié haute.
