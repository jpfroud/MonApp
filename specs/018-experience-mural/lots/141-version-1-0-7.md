# Lot 141 · T164 — Préparer la 1.0.7

**But.** Relire ensemble les lots 139 et 140, corriger, éprouver, puis geler avec la rigueur de la [1.0.6](138-version-1-0-6.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Gelée sur `2e5e78da`. Passe verte, image et essais réels réussis. Détail : [contrôles](../../../docs/operations/publication/controles.md).

**Règle d’arrêt.** Bloque un défaut nouveau par rapport à la 1.0.6, ou une perte par un geste ordinaire. Le reste va dans les limites connues.

## Relecture de l’ensemble

Deux agents neufs, en lecture seule : la réunion de deux textes, puis les rencontres des lots 139 et 140. **Deux bloquants**, tous deux dans la réunion des textes, reproduits puis corrigés.

| Corrigé, nouveau depuis la 1.0.6 | Essai rouge sans le correctif |
|---|---|
| **Bloquant.** Cellule dont la ligne est supprimée, doublée ou remplacée pendant la frappe : le texte se réunissait dans la ligne d’une autre personne. Il ne se réunit que si la ligne est prouvée, membres et visiteurs | `rich-together`, `merge-cell.test` |
| **Bloquant.** Mot corrigé pendant qu’un premier envoi tarde : « Idées de jiun de juin ». L’ancien envoi se règle d’abord, sous son numéro ; chacun garde son étape d’annulation | `rich-together` |
| Deux ajouts à la même place : le gras, la couleur ou le lien de l’un prenait les mots de l’autre. Chaque caractère garde maintenant son auteur, cellules comprises | `rich-text-merge.test`, dont 3 000 tirages, et `rich-together` |
| Deux lignes à puce ajoutées à la fin : une puce se perdait ; ligne insérée avant une puce : la puce changeait de ligne | `rich-text-merge.test` |
| Réponse perdue après un texte écrit sans liaison : le renvoi retirait le gras posé par l’autre | `rich-together` |
| Sous-groupe à navigation limitée ou présentation du tableau : un texte mis en forme était retenu sans rien dire. Il revient aussitôt, comme en 1.0.6 | `rich-together`, en sous-groupe |
| Fin d’une ligne complétée pendant que l’autre en ajoute une dessous : l’ajout allait sur la mauvaise ligne | `text-edit-merge.test` |
| Mise à jour pod par pod : l’annulation d’une grande copie, reçue par un serveur 1.0.6, sortait de l’historique. Elle reste, pour un second essai | `large-selection` |

Seconde relecture, un agent neuf, sur ces corrections : **aucun bloquant**. Un important, apporté par elles et jamais publié : une forme neuve écrite, puis vidée sans liaison après une réponse perdue, gardait son ancien texte. Corrigé (`rich-together`, rouge sans le correctif). `rich-together` et `large-selection` : 87 verts sur 87 sous les trois moteurs ; 44 parcours voisins sous Chromium, 442 sur 442.

### Laissé, sans perte

- Texte enregistré dont la réponse s’est perdue, page fermée aussitôt, puis mot remplacé par quelqu’un avant la réouverture : le mot d’origine revient à côté du nouveau.
- Texte enregistré, puis changé par quelqu’un avant sa réponse : il n’a pas d’étape d’annulation.
- Deux envois de suite sans réponse, puis l’objet verrouillé par quelqu’un et déverrouillé : un mot corrigé peut encore se doubler.
- Cellule réunie à la reprise d’un refus : l’avis de réunion précède d’un instant la réponse du serveur.
- Deux lignes pareilles hors de la cellule écrite, ou une autre cellule de la même ligne changée au même moment : pas de réunion, le texte revient à son auteur, comme en 1.0.6.
- Mise à jour pod par pod : rétablir la copie d’un tableau de cellules annulée en 1.0.7 peut être refusé par un pod encore en 1.0.6.
- Machine très chargée : « Rétablir » un verrou posé pendant un geste au hasard peut être refusé, et la page le dit. Graine 19032, dix pages à la fois : 4 rouges sur 30 ici, 3 sur 30 avec la vraie 1.0.6 ; aucun sur 36 à charge ordinaire.

## Rouges de CI, causes établies

| Rouge | Cause |
|---|---|
| `home-share-finish:405`, Chromium, une fois, `659e5b7d` | L’essai. Il copiait le lien avant que la page donne le clavier à « Copier le lien », une image plus tard. Même rouge en retardant l’image de 25 ms ; l’essai attend maintenant ce passage, vert avec 25 et 60 ms de retard |
| Le même, Firefox, une fois, `589fd3a2` | Un défaut, déjà en 1.0.6. Un lien préparé à la souris, « Copier le lien » pouvait rester sans le clavier : la page le lui donnait à l’image suivante, parfois avant qu’il existe. Elle attend maintenant qu’il soit affiché (`use-focus-once-drawn`, lot 130). L’essai neuf retient la réponse et avance l’image : rouge à coup sûr sans le correctif, vert avec, trois moteurs |
| `mind-map-style-selection:386`, Firefox, une fois, `f902a82b` | L’essai. Le serveur avait enregistré la dernière écriture, révision à l’appui ; Firefox ne l’avait pas encore signalée à l’essai, qui lisait la liste une seule fois. Les trois endroits pareils attendent maintenant cette liste : en retardant le signal de 60 ms, deux étaient rouges, tous sont verts. Trois moteurs |
| `attachment-transcripts:33`, WebKit, une fois, `f902a82b` | Un défaut, déjà en 1.0.6. À chaque changement fait par quelqu’un, « Chargement des fichiers… » s’affichait un instant au-dessus de la vidéo et poussait les boutons sous la souris : le clic tombait à côté. Rejoué : 28 à 33 clics sur 40 aboutissaient, selon le moteur ; 60 sur 60 après. La phrase ne sert plus qu’au premier chargement. Essai neuf, rouge sans le correctif, trois moteurs |
| `narrow-and-dark:58`, Chromium, une fois, `2e5e78da` | L’essai. Il lançait la touche et l’écoute des textes peints à 0,2 ms d’écart ; peinte avant l’écoute, la carte ne se repeignait plus. L’image de la CI montre le document bien coupé. Même rouge en peignant d’abord ; l’écoute précède maintenant la touche. Trois moteurs |
| `board-canvas-bounds:124`, WebKit, une fois, `2e5e78da` | L’essai, plus rapide qu’une personne : déplacer, Échap, cliquer et demander la description en 0,3 s. Le déplacement se dit après 0,4 s de calme et remplaçait la description. Établi par l’heure des gestes dans la trace. L’essai attend maintenant cette annonce. Code inchangé depuis la 1.0.6 |
| `administration:601`, WebKit chargé, ici : 2 passages sur 10, jamais en CI | Une course ancienne, dans un code inchangé depuis la 1.0.6 ; 0 sur 5 avec la vraie 1.0.6, moins chargée. Un autre compte entré pendant l’administration : l’accueil s’ouvre sur « Salons » au lieu d’« Accueil ». Rien de l’ancien compte ne s’y voit. Laissé pour la version suivante |

`dd635753`, sans les corrections de cette fiche : passe entière verte.

## Bancs à graines neuves, `659e5b7d`

| Banc | Graines | Résultat |
|---|---|---|
| Annuler sans cesse, avec pannes, deux pods | 19001 à 19003 | Sans défaut |
| Croquis | 19021 et 19022 | Sans défaut |
| Gestes au hasard, 0 et 30 objets | 19031 à 19036 | 10 verts sur 12. 19032 : le verrou ci-dessus. 19036 : un écart de 1 sur la quatorzième décimale d’une position, 3 fois sur 6 avec la vraie 1.0.6 aussi |
| Deux pods de versions différentes, avec la vraie 1.0.6 | 19041 à 19043 | Sans défaut |
| Page d’une version, serveur de l’autre, vraie 1.0.6 (`678fa2ee`) | | Cinq parcours sur cinq, dans les deux sens |

Le parcours « au réseau lent » du premier banc a été rouge une fois pendant la construction de l’image sur la même machine, puis vert au passage suivant.

**Suite serveur entière** : 4 566 essais, 4 503 réussis, 58 ignorés, les 5 écarts attendus.

## Essais réels avant le gel, ZIP d’essai de `659e5b7d`

- **Image** : démarrage sans privilège, sauvegarde, IA et SSO avec Compose, HTTPS, script de mise à jour Linux : réussis. Failles : une haute, CVE-2026-146838 (EXC-06), aucune critique, aucun secret, base du 29 décembre.
- **Docker, PowerShell 7** : installation neuve ; depuis la 1.0.6, par `-MettreAJour` et par la ligne à coller ; depuis la 1.0.5 et la 1.0.0, par `-MettreAJour`, avec retour : réussis.
- **Plusieurs pods, k3s à trois nœuds, depuis la 1.0.6** : mise à jour, retour, remontée, démonstration, version suivante : aucun refus, 0,2 s d’attente au plus.
- **Un pod** : depuis la 1.0.5, tout réussit. Depuis la 1.0.6, 229 tables identiques à chaque passage, réglage gardé, coupure de 9,5 s.
- **Une attente de 73 s**, une fois, à un pod, à une remontée depuis la 1.0.5 : une connexion ouverte pendant le changement de pod. Non revue en cinq passages mesurés entre la 1.0.6 et la 1.0.7, 11 s au plus. C’est la limite déjà annoncée avec la 1.0.6 quand la 1.0.5 s’arrête ; les relances du réseau l’expliqueraient aussi. Cause non prouvée ; le guide le dit en mots d’usage.

**Rejoué ensuite.** Sur `589fd3a2` : tout ce qui précède, plus la 1.0.6 à un pod par le script, 10,6 s de coupure au plus, et PowerShell tué à chacune des 21 commandes de la mise à jour, relancée avec succès. **Charge, 120 personnes et 5 000 objets**, trois passages alternés, `13806888` face à la vraie 1.0.6 : 95 % des écritures confirmées en 161 à 193 ms, contre 168 à 186.

Sur `f902a82b` : image, installation neuve, Docker depuis la 1.0.6 par les deux voies, plusieurs pods depuis la 1.0.6, 229 tables à un pod. Tout réussit.

## Gel sur `2e5e78da`

- **Passe `52645416488`** : 42 contrôles verts, Chromium 3 852, Firefox 3 809, WebKit 3 813. Deux jobs relancés une fois, `narrow-and-dark:58` et `board-canvas-bounds:124`, causes ci-dessus.
- **Image de la CI**, passe `52662875080`, `sha256:a0b6021e…` : même contenu que celle bâtie ici, sauf quatre fichiers de suivi et des droits de lecture. Contrôle de l’image et mise à jour Docker depuis la 1.0.6 rejoués avec elle.
- **Sur le ZIP de ce commit** : installation neuve, Docker depuis la 1.0.6 par les deux voies, plusieurs pods depuis la 1.0.6, 229 tables à un pod.
- **Failles, 30 décembre** : EXC-06 pour l’image de Canevif ; 19 pour celle de PostgreSQL, toutes sous EXC-07 à EXC-09 ; aucune pour Node ni pour les dépendances.

## Reste

- Une relecture humaine de la sécurité reste à faire.
- Pour la version suivante : l’accueil qui s’ouvre sur « Salons » après un changement de compte ; la description demandée juste après un déplacement, que l’annonce du déplacement remplace.
