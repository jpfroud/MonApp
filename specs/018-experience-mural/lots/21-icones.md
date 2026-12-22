# Lot 21 · Bibliothèque d’icônes

**But.** Trouver une icône pour presque n’importe quel mot, comme dans Mural. L’audit du 22 décembre 2026 a compté 81 icônes dans Canevif, contre une grande bibliothèque avec recherche dans Mural.

## Ce que fait Mural

Pages publiques lues le 22 décembre 2026. Aucune connexion à Mural.

| Point | Source |
|---|---|
| Le bouton **Icônes** de la barre de gauche ouvre un panneau avec un champ de recherche par mot-clé. | [Add icons](https://support.mural.co/s/article/add-icons), modifiée le 26 juin 2023 |
| Un clic sur un résultat ajoute l’icône. On peut aussi la glisser à l’endroit voulu. | même page |
| Une fois posée, l’icône change de taille, de couleur et de place. | même page |
| Avant toute recherche, le panneau montre des exemples d’icônes courantes. | [Work visually with icons](https://learning.mural.co/lessons/work-visually-with-icons) |
| La taille et la couleur se règlent dans la barre d’objet. | même leçon |
| Les icônes viennent du Noun Project, plus de deux millions. Une icône peut disparaître si son auteur la retire. | les deux pages |

Les deux pages ne disent rien d’une liste des icônes récentes, de catégories, de la langue de recherche, ni de l’endroit où tombe une icône ajoutée d’un clic. Voir aussi la [référence, section 2](../reference-mural.md#2-panneaux-doutils) : « Icônes : recherche et grille ».

## Critères d’acceptation

1. **Ouvrir.** Le bouton Icônes montre la recherche, les couleurs, les icônes courantes, puis les catégories avec leur nombre d’icônes. Une catégorie s’ouvre d’un clic.
2. **Chercher.** En français, sans tenir compte des accents, des majuscules ni du pluriel. Les synonymes comptent, plusieurs mots se combinent et l’anglais reste compris. Les meilleurs résultats viennent d’abord. Sans résultat, le panneau le dit.
3. **Poser.** Un clic, ou Entrée depuis la recherche, pose l’icône au centre de la vue. Un glisser la pose sous le pointeur, Échap abandonne. Au doigt, un balayage fait défiler la liste, un toucher pose et un appui maintenu permet de glisser. Glisser le bouton Icônes de la barre pose la dernière icône choisie, ou un sourire (geste du [lot 20](20-gestes-directs.md)).
4. **Régler.** La couleur se choisit avant la pose ou après, dans la barre d’objet. La taille change par les poignées. Chaque réglage s’annule.
5. **Ne rien changer à l’existant.** Les icônes déjà posées gardent leurs octets, leur nom et leur changement de couleur. Les exports en image, PDF, SVG et archive ne changent pas.
6. **Valider côté serveur.** Le serveur n’accepte de recolorer qu’une icône de sa liste fermée, après avoir vérifié chaque pixel. Un identifiant inconnu ou un dessin modifié est refusé. Aucun SVG n’est reçu du navigateur.
7. **Charger à la demande.** Ouvrir un tableau ne télécharge rien de plus. Les poids avant et après sont notés plus bas.
8. **Partout pareil.** Même résultat à 390 px, et un visiteur en lecture voit les icônes posées.
9. **Licences.** Les deux jeux ont leur notice dans l’application et figurent au SBOM. Aucune icône de marque.

## Choix du jeu d’icônes

J’ai cherché 341 mots d’atelier dans les étiquettes des deux jeux les plus proches du style actuel (grille de 24, trait de 2, bouts ronds).

| Jeu | Licence | Icônes, hors marques | Mots trouvés |
|---|---|---|---|
| Lucide 1.83.0, déjà dans l’application | ISC, et MIT pour la partie Feather | 2 140 | 302 |
| Tabler 3.52.0 | MIT | 5 113 | 320 |
| Les deux | | | 333 |

**Retenu : Lucide, complété par les icônes de Tabler dont le sujet manque à Lucide** (éolienne, feu tricolore, grue, poumon, passeport, papillon). Lucide dessine déjà l’interface et les 81 icônes actuelles : rien ne change de style, et les sujets en double sont écartés. Les logos déposés que contient Lucide (AirPlay, Bluetooth, Creative Commons) sont retirés.

Tabler 3.52.0 avait plus d’un mois. La 3.61.0 était sortie la veille : attendre laisse le temps de repérer un paquet piégé.

## Plan

1. **Données.** `scripts/generate-icon-library.mjs` lit les deux paquets, à version et empreinte fixées, et écrit des tracés simplifiés, rangés par catégorie. Les noms et synonymes français, écrits à part et relus, décident des icônes retenues.
2. **Image.** Une icône posée reste un objet `image` avec un PNG de 192 × 192, comme aujourd’hui : anciens clients, exports, miniatures et vue visiteur n’ont rien à apprendre. Le PNG porte l’identifiant de l’icône. Le même calcul, sans arrondi dépendant du navigateur, dessine l’icône dans le navigateur et la vérifie sur le serveur.
3. **Serveur.** `isPictogram` reconnaît les 81 anciens masques à l’octet près, et les nouvelles icônes au pixel près. Le drapeau `iconLibrary` du message `snapshot` annonce la bibliothèque : sans lui, la couleur d’une nouvelle icône ne se propose pas. Aucun changement de schéma.
4. **Panneau.** Recherche classée, icônes courantes, catégories repliées, tracés chargés par catégorie.
5. **Contrôles.** Tests du catalogue, de la recherche, de l’image et du serveur ; parcours à la souris, au clavier, au doigt et en vue visiteur ; mesure des poids ; revues de code et de sécurité.

## Pour la recette

La recherche d’images sur Internet, que Mural propose dans son panneau Images, reste hors de ce lot : elle dépend d’un service extérieur, avec une clé et des conditions d’utilisation. Le propriétaire décide s’il en veut une, et laquelle.

Restent à essayer sur de vrais appareils : le glisser au doigt et au stylet, et l’appui long sur un écran tactile sous Windows. Les scénarios simulent ces gestes.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Revenir en arrière |
|---|---|---|---|
| Pas de liste des icônes récentes | L’ajouter en mémoire locale | L’aide de Mural n’en décrit pas, et la consigne la réservait à ce cas | Ajouter une section au-dessus des icônes courantes |
| Lucide et Tabler, dessins copiés dans le dépôt | Lucide seul ; une dépendance npm de plus | 333 mots d’atelier trouvés sur 341, contre 302 avec Lucide seul. Copier évite d’installer un paquet de 5 000 dessins pour 473 | Retirer les noms `tb-` et relancer le script |
| Toute icône posée désormais porte le nouveau format, les 81 premières comprises | Garder deux formats à la pose | Un seul chemin de dessin et de contrôle. Les icônes déjà posées ne changent pas | Aucun besoin : les deux formats restent reconnus |
| Un identifiant publié garde son tracé pour toujours, et le script de génération y veille | Suivre les mises à jour des jeux | Le serveur compare les pixels : une icône redessinée ne se recolorerait plus | Donner un nouvel identifiant au nouveau dessin |
| Au doigt, maintenir 350 ms puis glisser | Glisser tout de suite, comme avant | La liste défile maintenant : un geste immédiat aurait empêché de la parcourir | Une constante dans `use-icon-drag.ts` |
| 30 icônes courantes, puis 25 catégories repliées | Tout afficher d’un coup | Mural montre des exemples courants avant la recherche. Replier évite de charger 507 Ko de tracés | Ouvrir des catégories d’office |
| 60 résultats, puis « Afficher plus d’icônes » | Tout afficher | « Flèche » en trouve plus de 200 | Une constante dans `IconBrowser.tsx` |
| Sans icône pour tous les mots, montrer les plus proches et le dire | Ne rien montrer | « Réunion zoologique » donne au moins « réunion » | Un test dans `IconBrowser.tsx` |
| La recherche compare des mots entiers, puis des débuts de mots | Chercher aussi au milieu des mots | « or » ramènerait « fort » et « bord » | `search.ts` |
| Un mot composé se cherche aussi en un seul mot : « postit », « back-up » | Une liste d’exceptions | La règle vaut pour tous les mots, présents et futurs | `spellings` et `spelled`, dans `search.ts` |
| Une recherche compte pour ses douze premiers mots | Tout chercher | Un long texte collé par erreur figerait la page | Une constante dans `search.ts` |
| Au doigt, ouvrir Icônes ne place pas le curseur dans la recherche | L’y placer, comme sur ordinateur | Le clavier du téléphone cacherait les icônes, ce que [PI1](../../001-tableau-collaboratif/pictogram-picker.md) évitait déjà. Il s’ouvre d’un toucher dans le champ | Une condition dans `App.tsx`, près de `focusToolPanel` |
| Au stylet, glisser sans attendre, comme à la souris | Maintenir d’abord, comme au doigt | C’était déjà le cas. La liste se parcourt au doigt, ou au stylet depuis les titres | Une condition dans `use-icon-drag.ts` |
| Corriger le canevas au-delà de 64 images | Le signaler au lot 20 | Un tableau de 65 icônes différentes se redessinait sans fin. La bibliothèque aurait rendu ce cas courant | `src/canvas-images.ts` |
| De loin, dessiner en entier les objets sans fond | Le signaler au lot 20 | Sous 55 % de zoom, une icône devenait un rectangle transparent, donc invisible, avant ce lot aussi. Aucun ralentissement mesuré sur 1 900 formes sans fond, à 20 % et à 50 % | Une ligne de `distantFill`, dans `Canvas.tsx` |
| Renommer cinq des 81 premières icônes : « Flèche vers la droite » au lieu de « Flèche droite », « Nuage » au lieu de « Cloud » | Garder leurs noms | Les noms suivent ceux du reste de la bibliothèque. L’ancien nom se cherche toujours, et les icônes déjà posées gardent le leur | `src/icon-library/names` |
| Rester dans cette fiche : ni émojis supplémentaires, ni panneau Images unique | Les ajouter, comme le proposait l’audit des écarts | La session parente a demandé de ne pas ouvrir d’autre chantier | Un lot à part, décrit dans « Reste à faire » |
| Quand l’animateur retire les images, le panneau déjà ouvert reste, et un clic explique le refus | Fermer le panneau | Même règle que pour les formes. Avant, le clic ne faisait rien, sans un mot | `placeImageObject`, dans `App.tsx` |
| Aucune limite de fréquence propre à la couleur | En ajouter une | Contrôler une icône prend 0,7 ms au plus. Les limites générales du serveur s’appliquent | `server/live.mjs` |

## Résultat

**Livré** le 22 décembre 2026, `811bba7e`. 2 605 icônes (2 132 de Lucide, 473 de Tabler) en 25 catégories. Sur 591 recherches d’atelier en français, 586 donnent une icône ; il manque un dessin pour abeille, nez, rouge, pantalon et robe.

**Poids**, en octets, tels que le serveur les envoie (sans compression). « Avant » est la branche commune `769d47d3`, « après » la même avec le lot.

| Moment | Avant | Après |
|---|---|---|
| Ouvrir un tableau (`App` et `Canvas`, scripts et styles) | 1 642 950 | 1 645 083 |
| Ouvrir la vue visiteur (`VisitorBoard`) | 124 278 | 124 278 |
| Sélectionner une image ou une icône | 145 993 | 0 |
| Ouvrir le panneau Icônes | 145 993 | 239 336 |
| Glisser le bouton Icônes sans avoir encore choisi d’icône | 145 993 | 27 232 |
| Ouvrir une catégorie | | 7 409 à 36 296 |
| Une icône posée, en moyenne | 1 846 | 1 702 |

**Compatibilité.** La version `f71e6d64`, sans la bibliothèque, affiche les nouvelles icônes et ne propose pas d’en changer la couleur ; celle des 81 premières reste réglable. Une icône copiée vers un autre tableau garde ses octets et sa couleur réglable.

Sur le serveur, la liste fermée ajoute 16 ms au démarrage et 7 Mo de mémoire. Contrôler une recoloration prend 0,7 ms la première fois qu’une icône est vue, 0,2 ms ensuite.

**Contrôles**, joués sur la version fusionnée avec la branche commune `769d47d3`, sauf mention contraire.

| Contrôle | Résultat |
|---|---|
| 19 scénarios de la bibliothèque, choix, couleur et catalogue des icônes, glisser depuis la barre, barre du téléphone, visite du tableau | 49 sur 49 sous Chromium, sous Firefox et sous WebKit |
| Suite produit | 2 266 tests : 2 207 réussis, aucun échec, 59 laissés de côté, comme avant le lot |
| Onze autres parcours, dont la bibliothèque de contenu et les grilles, sous Chromium | 127 sur 127 |
| Huit parcours voisins sous les trois moteurs, sur `4773e25a` | Chromium 79 sur 79, WebKit 78 sur 78, Firefox 77 sur 78 |
| Couleur d’une icône, avec un serveur d’avant cette fonction | 12 sur 12 |
| Types, construction, contenu du paquet livré et inventaire des licences, comme la CI | conformes |
| Semgrep, comme la CI, sur `server` et `src`, version `9fb40d77` | 693 fichiers, aucune alerte |
| Avant le push : icônes et parcours touchés par les dernières fusions, sous Chromium, version `9fb40d77` | 85 sur 85 |
| Écrans à 1440 et 390 px, version poussée | regardés : rien ne déborde, aucune erreur dans la console |

L’échec sous Firefox, `canvas-context-menu` « Alt drag places copies », ne vient pas du lot : répété vingt fois sur la branche commune seule, il échoue aussi, une fois. Le scénario lit les messages envoyés une seule fois, parfois avant que Playwright ne les ait signalés. L’intégration a déjà corrigé la même course dans le scénario suivant (`133be189`).

Non joué ici : la détection de secrets et l’image Docker de la CI.

**Revues.** Quatre relectures par `enterprise-reviewer`, la dernière sur les corrections finales ; une par `enterprise-security-reviewer` ; la revue GStack, avec sept lecteurs spécialisés et deux lecteurs hostiles. Tous leurs constats sont corrigés ou notés ici. Les principaux défauts corrigés grâce à elles :

- une icône posée devenait invisible sous 55 % de zoom, avant ce lot aussi ;
- un tableau de plus de 64 images différentes se redessinait sans fin ;
- une petite image piégée obligeait le serveur à décompresser plusieurs mégaoctets ;
- un second doigt laissait l’icône en main, et Entrée après un chargement raté ne redemandait rien ;
- « to do list » trouvait des chevrons, et « postit » rien.

L’avis extérieur de Codex, prévu par GStack, n’a pas eu lieu : l’outil n’est pas installé ici.

## Reste à faire

Du plus visible au moins visible.

1. **Émojis.** Le panneau Images garde ses 90 émojis, en cinq groupes, et leur recherche à part. L’audit des écarts proposait les 1 932 émojis d’Unicode et une seule recherche pour les émojis et les images.
2. **Netteté.** Une icône agrandie au-delà de 192 px devient floue, comme avant. Tracer le dessin au lieu de l’image la garderait nette, mais changerait les exports.
3. **Couleur en lot.** Une icône se recolore à la fois, comme avant.
4. **Cinq mots sans dessin** : abeille, nez, rouge, pantalon et robe.
