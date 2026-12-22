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
3. **Poser.** Un clic, ou Entrée depuis la recherche, pose l’icône au centre de la vue. Un glisser la pose sous le pointeur, Échap abandonne. Au doigt, un balayage fait défiler la liste, un toucher pose et un appui maintenu permet de glisser.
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

## Décisions prises en autonomie

| Choix | Autres options | Raison | Revenir en arrière |
|---|---|---|---|
| Pas de liste des icônes récentes | L’ajouter en mémoire locale | L’aide de Mural n’en décrit pas, et la consigne la réservait à ce cas | Ajouter une section au-dessus des icônes courantes |
| Lucide et Tabler, dessins copiés dans le dépôt | Lucide seul ; une dépendance npm de plus | 333 mots d’atelier trouvés sur 341, contre 302 avec Lucide seul. Copier évite d’installer un paquet de 5 000 dessins pour 473 | Retirer les noms `tb-` et relancer le script |
| Toute icône posée désormais porte le nouveau format, les 81 premières comprises | Garder deux formats à la pose | Un seul chemin de dessin et de contrôle. Les icônes déjà posées ne changent pas | Aucun besoin : les deux formats restent reconnus |
| Un identifiant publié garde son tracé pour toujours | Suivre les mises à jour des jeux | Le serveur compare les pixels : une icône redessinée ne se recolorerait plus | Donner un nouvel identifiant au nouveau dessin |
| Au doigt, maintenir 350 ms puis glisser | Glisser tout de suite, comme avant | La liste défile maintenant : un geste immédiat aurait empêché de la parcourir | Une constante dans `use-icon-drag.ts` |
| 30 icônes courantes, puis 25 catégories repliées | Tout afficher d’un coup | Mural montre des exemples courants avant la recherche. Replier évite de charger 507 Ko de tracés | Ouvrir des catégories d’office |
| 60 résultats, puis « Afficher plus d’icônes » | Tout afficher | « Flèche » en trouve plus de 200 | Une constante dans `IconBrowser.tsx` |
| Sans icône pour tous les mots, montrer les plus proches et le dire | Ne rien montrer | « Réunion zoologique » donne au moins « réunion » | Un test dans `IconBrowser.tsx` |
| La recherche compare des mots entiers, puis des débuts de mots | Chercher aussi au milieu des mots | « or » ramènerait « fort » et « bord » | `search.ts` |
| Corriger le canevas au-delà de 64 images | Le signaler au lot 20 | Un tableau de 65 icônes différentes se redessinait sans fin. La bibliothèque aurait rendu ce cas courant | `src/canvas-images.ts` |

## Résultat

**Livré.** 2 605 icônes (2 132 de Lucide, 473 de Tabler) en 25 catégories. Sur 591 recherches d’atelier en français, 586 donnent une icône ; il manque un dessin pour abeille, nez, rouge, pantalon et robe.

**Poids**, en octets, tels que le serveur les envoie (sans compression) :

| Moment | Avant | Après |
|---|---|---|
| Ouvrir un tableau (`App` et `Canvas`, scripts et styles) | 1 504 032 | 1 505 813 |
| Ouvrir la vue visiteur (`VisitorBoard`) | 124 743 | 124 743 |
| Sélectionner une image ou une icône | 145 993 | 0 |
| Ouvrir le panneau Icônes | 145 993 | 238 030 |
| Ouvrir une catégorie | | 7 409 à 36 296 |
| Une icône posée, en moyenne | 1 846 | 1 702 |

Sur le serveur, la liste fermée ajoute 16 ms au démarrage et 7 Mo de mémoire. Contrôler une recoloration prend 0,7 ms la première fois qu’une icône est vue, 0,2 ms ensuite.

RESTE
