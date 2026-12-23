# Lot 12 · Clôture du développement

**But.** Constater que l’expérience tient la comparaison, puis **s’arrêter** pour la recette du propriétaire. Tâches T22 à T24.

- Parcourir la référence section par section, application ouverte, et noter chaque écart restant. Corriger ou l’inscrire dans `docs/project/parite-usage-mural.md` et `docs/project/feature-parity.md`.
- Bibliothèque de contenu : vérifier le lot écrit par l’audit (17).
- Restes antérieurs à cette spécification : la compensation des réactions V2 et sa révocation durable (`specs/001-tableau-collaboratif/sticky-clear.md`) sont inactives. Dire au propriétaire ce qu’elles apportent, dans le guide de recette ; ne pas les activer.
- Reporter dans `docs/project/decisions.md` les « Décisions prises en autonomie » de toutes les fiches, et les résumer dans le guide de recette.
- Suites complètes sur trois moteurs, accessibilité, revue indépendante (`enterprise-reviewer`) et revue de sécurité (`enterprise-security-reviewer`).
- Préversion et guide OpenShift, comme au [lot 04](04-preversion.md).
- **Ne pas engager** la qualification longue ni la charge à 120 éditeurs : elles attendent la recette du propriétaire.

**Résultat.** T22 est faite le 23 décembre 2026 ; T23 et T24 restent. Constats, corrections et trois lots proposés : [usage-compare.md](../../../docs/project/usage-compare.md).

- Dézoom : `src/distant-text.ts`, `src/Canvas.tsx`. Zones : `src/grid-cover.ts`, `src/view-fit.ts`. Guide et touche du visiteur : `src/first-steps/`, `src/visitor/VisitorTools.tsx`.
- Restes des zones : pas de teinte pendant un glisser depuis le panneau ; une position ou une largeur tapée dans les propriétés ne prend aucun post-it ; création refusée, avec un message, si une autre personne déplace un post-it recouvert.

**Décisions prises en autonomie.**

- Une grille prend un post-it dont le milieu tombe dedans ; vide, elle prend celui qu’elle recouvre d’au moins un quart. Ctrl suspend la prise. Écarté : prendre tout ce qu’elle touche.
- Restent dehors : objets groupés, verrouillés, tournés ou masqués par le plan. Une colonne de planificateur ne prend rien.
- Une zone neuve se réduit à 60 % de la vue sur un canevas borné ; une grille neuve garde 420 px de large.
- Le guide attend la fin du minuteur pour s’ouvrir seul ; l’Aide l’ouvre toujours. Écarté : ne jamais l’ouvrir sur un tableau déjà rempli.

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
