# Lot 12 · Clôture du développement

**But.** Constater que l’expérience tient la comparaison, puis **s’arrêter** pour la recette du propriétaire. Tâches T22 à T24.

- Parcourir la référence section par section, application ouverte, et noter chaque écart restant. Corriger ou l’inscrire dans `docs/project/parite-usage-mural.md` et `docs/project/feature-parity.md`.
- Bibliothèque de contenu : vérifier le lot écrit par l’audit (17).
- Restes antérieurs à cette spécification : la compensation des réactions V2 et sa révocation durable (`specs/001-tableau-collaboratif/sticky-clear.md`) sont inactives. Dire au propriétaire ce qu’elles apportent, dans le guide de recette ; ne pas les activer.
- Reporter dans `docs/interne/decisions.md` les « Décisions prises en autonomie » de toutes les fiches, et les résumer dans le guide de recette.
- Suites complètes sur trois moteurs, accessibilité, revue indépendante (`enterprise-reviewer`) et revue de sécurité (`enterprise-security-reviewer`).
- Préversion et guide OpenShift, comme au [lot 04](04-preversion.md).
- **Ne pas engager** la qualification longue ni la charge à 120 éditeurs : elles attendent la recette du propriétaire.

**Résultat.** T22, T23 et T24 sont faites le 23 décembre 2026, hors quatrième préversion, suivie au [lot 04](04-preversion.md). La [recette du propriétaire](../../../docs/quality/recette-proprietaire.md) est prête à être jouée. Constats, corrections et trois lots proposés : [usage-compare.md](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/usage-compare.md).

- Dézoom : `src/distant-text.ts`, `src/Canvas.tsx`. Zones : `src/grid-cover.ts`, `src/view-fit.ts`. Guide et touche du visiteur : `src/first-steps/`, `src/visitor/VisitorTools.tsx`.
- Restes des zones : pas de teinte pendant un glisser depuis le panneau ; une position ou une largeur tapée dans les propriétés ne prend aucun post-it ; création refusée, avec un message, si une autre personne déplace un post-it recouvert.

**Décisions prises en autonomie.**

- Une grille prend un post-it dont le milieu tombe dedans ; vide, elle prend celui qu’elle recouvre d’au moins un quart. Ctrl suspend la prise. Écarté : prendre tout ce qu’elle touche.
- Restent dehors : objets groupés, verrouillés, tournés ou masqués par le plan. Une colonne de planificateur ne prend rien.
- Une zone neuve se réduit à 60 % de la vue sur un canevas borné ; une grille neuve garde 420 px de large.
- Le guide attend la fin du minuteur pour s’ouvrir seul ; l’Aide l’ouvre toujours. Écarté : ne jamais l’ouvrir sur un tableau déjà rempli.

## Comparaison d’usage, seconde partie

Faite le 23 décembre 2026, après les lots 13 à 55. Constats, 117 lignes de poids 2 et trois vidéos point par point : [usage-compare.md](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/usage-compare.md).

- Corrigé : pose d’un grand contenu montrée en entier (`src/Canvas.tsx`, `whole`), zone trop petite évitée (`src/unaimed-place.ts`), aperçu à l’enregistrement (`src/content-library/SaveToLibrary.tsx`), titres des modèles (`server/templates/`), en-tête du tableau dynamique, liens de l’accueil.
- Relecture, `enterprise-reviewer`, en lecture seule : rien de bloquant. Trois importants corrigés, avec un essai chacun : grande zone encore recouverte quand la vue est dedans, vue trop éloignée qui ne s’écartait pas davantage, aperçu figé quand le plan masque un objet. Mineurs laissés : boutons d’en-tête d’un tableau dynamique sous 24 px quand on dézoome ; débordement horizontal des modèles non contrôlé par un essai.

**Décisions prises en autonomie, seconde partie.**

- La quatrième préversion corrigeait aussi la vue d’un grand modèle. Un seul mécanisme est gardé, celui qui couvre la bibliothèque et les vues sous 30 % ; les essais des deux restent.
- La vue s’écarte seulement pour un modèle ou un contenu de bibliothèque posé sans viser et plus grand qu’elle. Écarté : le faire pour tout ajout, ce qui bougerait la vue pour un seul objet.
- Le texte perdu au rechargement et celui du visiteur ne sont pas corrigés ici : ils touchent au direct et demandent un lot.

**Essais, seconde partie.** `templates` et `content-library` sous les trois moteurs : 155 réussis, 1 échec WebKit (« les gestes faits sur un contenu se rétablissent après lui »), réussi trois fois sur trois à part ; cause non établie. Douze autres parcours touchés, trois moteurs : 276 réussis, 3 ignorés, aucun échec. Après fusion de la quatrième préversion : `templates`, `touch-tools` et `dynamic-table`, 105 réussis ; suite produit, 3 304 essais, 3 236 réussis, 67 ignorés, 1 échec de durée dans `styled-paste`, réussi trois fois sur trois à part. Suite navigateur complète et réseau lent non rejoués.

## Seconde relecture de sécurité

Faite le 23 décembre 2026, avant le reste du lot, sur les corrections que personne n’avait relues. Cinq relectures courtes, puis une sur les corrections elles-mêmes. Aucun texte privé lisible avant sa révélation, aucune exécution de code trouvée.

| Défaut prouvé par un essai | Correction |
|---|---|
| Texte repris en manche sans auteurs : il gardait la place où tous avaient vu son auteur écrire | Place tirée au hasard, vue centrée dessus, message |
| Nombre de notes privées d’une personne donné par l’aperçu de son retrait | Phrase fixe, sans nombre |
| Administrateur retiré qui revient par une invitation préparée | Ses invitations se ferment avec son retrait, inscrites au journal |
| Accès retiré pendant une désactivation, rendu à la réactivation | Effacé aussi de l’accès gardé |
| Serveur figé de 5 à 10 s : carte mentale profonde, colonne de planificateur supprimée, planificateurs en nombre | Travail borné, voir TM-071 |
| Débit d’un planificateur, onglets, commentaires et lectures lourdes sans limite | Limites par connexion ou par compte |
| Invitation dans une cellule ouverte sans avertissement | Même fenêtre que depuis une carte |
| Image démesurée, SVG et Draw.io piégés | Refus sur le contenu, lecture en une passe |
| Trois contournements de ces corrections, trouvés à leur relecture : journal des invitations effacé, nœud supprimé puis recréé ailleurs, commentaires de présentation | Fermés, chacun avec son essai |
| Pendant une manche privée, un texte écrit dans une grille liée, dans des sous-titres ou par la révélation d’une zone préparée paraissait aux autres | Refusés au serveur jusqu’à la fin de la manche |

**Décisions prises en autonomie.** Limites de TM-071. Une carte déjà plus profonde que 200 niveaux s’ouvre et s’annule, sans nœud neuf au bout. Une image trop grande déjà enregistrée garde sa place, vide. Elle se supprime seule, mais ne se copie ni ne se rétablit. Un retrait ferme aussi les invitations de membre dont le journal ne dit plus l’auteur.

**À décider par le propriétaire.** Membre changé en invité, qui garde les tableaux ouverts par l’accès général. Adresse non vérifiée dans l’import Mural. Contenu masqué que reçoit un visiteur qui modifie (lot 11).

**Transmis.** Image et texte de remplacement posés pendant une manche privée : corrigé par la session des images privées.

**Non relu.** Appels audio et vidéo, sous-groupes, annuaire SCIM, partage à des groupes, analyseurs Mermaid et Visio, exports PDF.

## Troisième relecture de sécurité

Faite le 23 décembre 2026. Trois relectures en lecture seule (appels, sous-groupes, annuaire et groupes ; imports ; page et navigateur), une lecture des corrections restées sans relecture, puis une relecture des corrections ci-dessous. Aucune exécution de code, aucune fuite entre espaces, aucun texte privé lisible trouvé dans ce qui a été lu.

| Défaut | Correction |
|---|---|
| Personne suspendue par l’annuaire ou désactivée dans l’espace : les invitations qu’elle avait créées restaient valables | Fermées dans la même transaction, celles des espaces inscrites au journal |
| Un seul compte pouvait tenir tous les appels du service | Trois appels au plus par compte, y compris ceux dont le relais n’a pas confirmé l’arrêt |
| Un participant qui répète une commande arrêtait celles des autres | Part propre du débit pour qui n’anime pas |
| Collage, Mermaid, Visio, PowerPoint et dates Excel : page figée par un petit fichier | Lecture en une passe ; la lecture Visio s’annule |
| Consigne d’étape : une adresse qui en imite une autre s’ouvrait sans avertir | Même fenêtre que depuis un objet |
| Déconnexion dans une autre fenêtre : l’accueil gardait les noms jusqu’au retour | Vidé à la lecture suivante, quelques secondes |
| Liste des personnes exportée : signes de formule en pleine chasse non neutralisés | Même filtre que les tableaux |
| Journal muet sur les liens visiteurs | Création, changement de droit et coupure, sans l’adresse du lien ; réserve à part, qui ne chasse pas les autres partages |

Preuves : chaque défaut d’import, l’adresse, la déconnexion et les invitations échouent sur `14b6432a` et passent ici. Sur l’ancien code, le collage et Mermaid prenaient 77 s, contre 0,15 s ; les dates Excel 71 s sous Firefox, contre moins de 5 s. Sous Chromium et WebKit, les dates Excel ne figeaient pas.

Suites, lancées ensemble sur la même machine : produit, 3 239 essais, 3 167 réussis, 67 ignorés, 5 non aboutis (4 sur délai ou durée, 1 entraîné par le précédent) ; les trois fichiers concernés passent rejoués à part. Navigateur, 21 fichiers touchés sur trois moteurs : 291 réussis, 2 ignorés, 1 échec WebKit dans `presentation-bar`, réussi trois fois sur trois à part. Après fusion, la suite produit rejouée seule passe : 3 277 essais, 3 210 réussis, 67 ignorés, aucun échec. Suite navigateur complète non rejouée.

`667b3391`, `ecb57a9c`, `30d154d1` et `0e6d61f1` : côté serveur, aucun défaut trouvé. La partie navigateur du tableau dynamique et des panneaux n’a pas été lue en profondeur.

**Décisions prises en autonomie.**

- Trois appels par compte. Écarté : un seul, qui gênerait un changement de tableau. Réglage : `hostedLimit` dans `server/board-calls.mjs`.
- Une suspension ne ferme que les invitations dont l’auteur est connu. Écarté : fermer aussi les autres, comme au retrait, car l’annuaire agit sans geste d’un administrateur.
- L’essai « the screen holder can always release the grant » change d’attente : le débit épuisé par une personne ne bloque plus l’animation. Il vérifie toujours que rendre l’écran ne rend pas de débit.
- Restent dans le navigateur après une déconnexion les identifiants et dates des derniers tableaux et salons ouverts, sans nom.

La relecture des corrections n’a rien trouvé de bloquant. Ses trois constats importants (désactivation, arrêt non confirmé, deux parcours Visio restants) sont corrigés, chacun avec un essai qui échouait.

**Limites du journal.** Un lien coupé par une suspension, un transfert ou un archivage n’a pas sa propre ligne : seul le geste qui le coupe en a une. Changer la durée ou la phrase secrète d’un lien n’est pas inscrit. Les invitations de tableau fermées par l’annuaire non plus. Les invitations d’espace fermées par l’annuaire portent le nom de la personne suspendue, faute d’auteur « annuaire » dans la table. Plusieurs comptes complices peuvent encore épuiser le débit commun d’un appel.

**À décider par le propriétaire.**

- Un partage d’écran que le relais ne confirme pas termine l’appel pour tous, même demandé par un lecteur. Ce choix protège l’appel ; un essai le fixe.
- Une réactivation par l’annuaire rend aussi l’administration, contrairement à une réactivation dans Canevif.
- Une visite reste ouverte sept jours sur le même navigateur, sans redemander la phrase secrète (lot 48).

**Firefox et l’analyse axe des écrans `organization-*`.** Cause non trouvée, essais inchangés. Établi : le processus de la page s’arrête sur une erreur mémoire (signal 11) du moteur livré avec Playwright, pendant axe. Dans `organization-guest-files`, la règle `aria-allowed-attr` seule suffit, quatre fois sur quatre ; `html-has-lang` et `color-contrast` passent seules. Sans les blocs `section[aria-labelledby]` de la page de réglage, l’analyse va au bout ; sans les boutons, les cases ou les `fieldset`, elle échoue encore. Suite proposée : réduire l’un de ces blocs à une page isolée, puis essayer un Firefox plus récent.

**Non relu.** Réponse réelle de LiveKit et sa configuration, `tools/mural-export`, extraction de pages PDF, exports du tableau, durée d’un changement de rôle d’un très grand groupe, file commune des imports en masse, page visiteur gardée par le bouton « Précédent ».

**Laissé.** Le total des pixels d’une présentation PowerPoint n’est pas borné, seule chaque image l’est (20 millions) : la limite de Visio, 60 millions, refuserait des présentations de photos ordinaires. À mesurer avant de choisir.

## Quatrième relecture

Faite le 23 décembre 2026 par trois agents en lecture seule, qualité et sécurité, sur `7bb8ecdd`, `9e2e3a58`, `c56eebf8` et `3e42021e`. Aucun défaut bloquant.

| Défaut | Correction |
|---|---|
| Un éditeur entré librement dans un espace lisait l’adresse des membres | Adresse masquée (`l…@domaine`) pour qui n’administre pas l’espace, sur chaque route et sur la liaison directe ; retrait d’une personne par son compte |
| L’adresse exacte d’une personne déjà présente était cherchée sans réponse utile | « X a déjà accès », sans préparer de lien |
| Un membre changé en invité gardait des invitations qui l’auraient refait membre | Fermées avec la conversion |
| Fermer un espace consommait la réserve du journal des ouvertures | Les fermetures ne comptent plus |
| Modifier des modèles pouvait chasser du journal les retraits | Deux réserves séparées |
| Un tableau très lourd était lu en entier avant d’être refusé comme modèle | Refus dès 24 Mio, avant lecture |
| Visio : la forme maîtresse était relue pour chaque objet visible | Lue une fois |
| Post-it écartés alors que la grille allait refuser le dépôt, aperçu à la mauvaise taille ou périmé | Même calcul que le dépôt, relu quand la grille change |
| Un dépôt sous la dernière rangée se rangeait au milieu | Rangé à la fin |

Preuves : cinq essais produit et cinq essais navigateur échouent sur `70040ccd` et passent ici ; deux autres passaient déjà. Après la dernière fusion : `pnpm check` et `pnpm build` passent ; suite produit, 3 309 essais, 3 242 réussis, 67 ignorés, aucun échec ; cinq fichiers navigateur touchés, 34 réussis par moteur. Le parcours de recette a été joué dans Chromium à 1440 px, hors dépôt d’image, entrée de Lou dans l’espace et confirmation d’archivage. À 390 px, seule l’ouverture d’un tableau a été regardée.

**Décisions prises en autonomie.**

- Sur un tableau d’espace, l’adresse entière reste à qui administre l’espace. Écarté : ne montrer que le nom, qui ne départage pas deux homonymes. L’export CSV et la recherche par adresse de la page Personnes suivent la même règle.
- Un tableau personnel garde les adresses entières : son propriétaire les a saisies.
- Une grille qui refuse un dépôt n’écarte plus ses post-it. Écarté : les écarter puis les ramener.
- Un modèle se refuse au-delà de 24 Mio de source, quatre fois la limite du contenu.

**À décider par le propriétaire.** Une personne exclue revient avec un autre compte tant que l’inscription est ouverte : aucun correctif simple et sûr trouvé (TM-076).

**Limites.** Une adresse devinée en entier se confirme par la recherche. La grille de départ ne se resserre qu’au lâcher. Plusieurs post-it à la fois, un groupe ou un post-it tourné n’écartent rien. Plusieurs modèles sortis de l’espace le même jour ne laissent qu’une ligne de journal, sans leur nom. Le débit commun de l’installation n’est pas épuisé par un essai.

**Non rejoué.** Suite navigateur complète, laissée à la CI.
