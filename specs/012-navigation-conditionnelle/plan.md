# Plan · Navigation conditionnelle de prototype

**Branche** · `codex/canevif-prototype-conditions`

**Spécification** · [012](spec.md)

## Synthèse

Ajouter à un lien de prototype une règle déclarative à deux destinations, pilotée par une case de la lecture courante. L’éditeur utilise l’inspecteur. La lecture réutilise le lecteur, son dictionnaire d’incarnations, son rendu et sa liste d’interactions.

## Contexte technique

| Sujet | Décision |
| --- | --- |
| Produit | React et TypeScript, géométrie Canvas, liens et cases natifs. |
| Écriture | Opération de tableau Node/SQLite existante et son groupe atomique. Aucune table ni route supplémentaire. |
| Données | Définition optionnelle dans le JSON d’objet. L’état joué reste dans le lecteur vivant. |
| Charge | Un choix résout deux identifiants en mémoire. La préparation du rendu de cadre garde ses limites. Vérifier le retrait pendant RAF/décodage et le maintien du focus. |
| Preuve | Node 24, Chromium, Firefox, WebKit, fixtures synthétiques. Le prédécesseur retenu pour la compatibilité est le gel construit `d94b3b0d3bcf30ae8fc62f954d98191ae7ce0779`, manifeste Linux amd64 `sha256:f75ad9bb94a5bd50865cdb141cae252e1a4bb79e9d35717dbe24303b65a10677`. |

## Constitution et revue

Le champ déclaratif ne peut exécuter ni code ni requête. Les trois références sont des objets du tableau écrit. L’opération existante vérifie la session, le rôle et la portée d’atelier avant les comparaisons. La lecture prend ses objets dans la scène autorisée. Les décisions de promotion, de compatibilité sur données réelles et d’installation partagée suivent leurs validations distinctes.

La revue a retenu une condition exclusive du lien direct. Elle évite un chemin de secours ambigu sur un ancien lecteur. Les principaux risques sont l’écrasement d’une règle éditée à distance, le clic pendant un rafraîchissement, le renvoi aux objets d’origine après un collage partiel et le contenu potentiellement contradictoire après un retour d’image. Le plan refuse les références de mauvais type et les modifications non comparées. Le lecteur neutralise les relations incomplètes. Le retour est éprouvé sur des copies synthétiques.

## Phases

1. **Stockage et fabrication.** Ajouter le champ commun, la validation d’objet et la comparaison de la définition courante. Traiter ensemble la conversion du lien direct. Vérifier création, référence hors tableau, verrou, refus en lecture seule et conflit. Identifier les voies de copie, de version, d’export et de sélection qui remappent ou élaguent les références.
2. **Lecteur et édition.** Ajouter les branches à la projection du hotspot et résoudre la destination à l’activation d’après la case autorisée et son incarnation. Afficher les champs dans l’inspecteur de lien avec brouillon local, validation explicite et résumé en lecture. Réutiliser les mécanismes de rafraîchissement et de récupération du focus du lecteur.
3. **Réintégration.** Qualifier les deux lecteurs, le changement de case à écran constant, la navigation interécran, la révocation, l’import et la copie. Construire l’image candidate, comparer les deux formats sur les deux images et ouvrir une sauvegarde synthétique sur un volume distinct. Les champs inconnus ou les mutations du prédécesseur ne doivent pas déclencher une navigation implicite.

## Organisation

`server/validation.mjs`, `server/prototype-targets.mjs` et `server/store.mjs` protègent l’écriture. `src/prototype-layout.ts` et `src/PrototypePlayer.tsx` portent la projection et la lecture. `src/App.tsx` relie l’inspecteur, la comparaison et les opérations confirmées. `src/clipboard.ts` et les projections versionnées gèrent les sélections et les copies. Les essais produit et navigateur se développent par parcours complet.

[Revue de conception](research.md) · [Données](data-model.md) · [Contrat](contracts/prototype-branch.md) · [Recette](quickstart.md)
