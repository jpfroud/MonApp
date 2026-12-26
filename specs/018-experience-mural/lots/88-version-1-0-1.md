# Lot 88 · Préparer la 1.0.1

**But.** Tâche T109. Corriger les défauts connus de la 1.0.0, le produit d’abord, et chercher ceux de la même famille : un écran faux un instant quand le serveur ou la page répond lentement. Pas de gel ni d’image avant l’accord du pilotage.

## Corrigé, avec un essai qui échoue sans le correctif

| Défaut | Cause | Essai |
|---|---|---|
| T107 · Objet lâché par une autre personne, qui repasse par sa place de départ | L’aperçu se retirait 80 ms après le geste, même si la page n’avait pas encore peint l’enregistrement ; et la fin du geste pouvait partir avant lui | `released-object.spec.mjs`, `motion-drawing.test.mjs` |
| Même effet en sortant une note d’une grille, réponse lente | La place s’enregistre par HTTP : rien ne disait qu’elle était gardée | `released-object.spec.mjs`, avec et sans geste suivant |
| Même effet pour le texte, chez un visiteur au réseau lent | L’aperçu s’effaçait avant que le visiteur ait relu le tableau | `released-object.spec.mjs` |
| T105 · Personne active déconnectée (1008) après un serveur calé | Messages comptés à la lecture | `stalled-server.spec.mjs`, `standstill.test.mjs` |
| T108 · Cellule écrite en privé, arrivée après la fin, montrée à tous | Rien ne disait qu’elle datait de la manche | `late-private-writing.spec.mjs` et `.test.mjs` |
| Le texte refusé en privé repartait de lui-même, jusqu’à trois fois : il pouvait se montrer après la manche | Reprise automatique d’un tableau, sans regarder la raison du refus | Même parcours |
| Cellule refusée puis corrigée : « modifiée par quelqu’un d’autre », à tort | Elle se rouvrait sur le contenu refusé, pas encore remplacé à l’écran | Même parcours |
| **Page figée sans fin par un simple clic droit**, ou en choisissant plusieurs objets, quand leur place ou leur taille est fractionnaire | `reach` (`frame-layout.ts`) retirait un excès trop petit pour changer la longueur. Déplacer ou dessiner à un zoom autre que 100 % donne de telles places | `context-menu-fraction.spec.mjs`, `area-gesture.test.mjs` : sans fin sur la 1.0.0 |
| `workshops-resumed` : « un curseur masqué s’est montré » | L’essai, pas le produit : il cherchait « 4321 » dans tout le message, identifiants tirés au sort compris | Il lit les champs de place ; il échoue 4 fois sur 4 si la fuite est simulée |
| Un stockage local bloqué retenait l’envoi pour toujours, sans message | L’envoi attendait le brouillon local sans limite ; il part maintenant après 3 s, avec l’avertissement habituel | `late-private-writing.spec.mjs` |
| T104, deux points sur cinq, et la même garde sous Kubernetes | Étiquette des volumes non exigée ; clés vides prises pour identiques | `former-erase.test.mjs`, scripts Windows imités (CI) |
| T103, partie serveur | `last_pong_timestamp` refusé à la reprise d’un appel | `board-call-signal.test.mjs` |

`late-answers-screen.spec.mjs` relève chaque image de l’auteur et d’une autre personne, réponses retardées de 700 ms et 1,4 s : supprimer, annuler, rétablir, déplacer. Une seule transition à chaque fois, aucun défaut trouvé.

**Régression de ce lot, corrigée avant publication.** La passe `52012595310` a montré qu’une note lâchée dans une grille restait, chez les autres, là où elle avait été lâchée tant que l’auteur attendait sa réponse. La page qui déplace annonce maintenant le lâcher (`dropped`) : la place enregistrée l’emporte dès qu’elle est peinte. Essai existant, `auto-grid-area.spec.mjs:250`, et deux essais produit nouveaux.

## Pas corrigé, ou pas établi

- **T106, page figée sous WebKit : cause non établie.** Les fichiers partagés sont trop gros pour une lecture entière : un agent a lu les passages de ce chemin, pas tout `App.tsx` ni tout `Canvas.tsx`. File de commandes, reprises, effets et publication se terminent. Les deux défauts trouvés en chemin (`reach`, stockage local) sont corrigés, mais aucun n’explique le relevé. Pour trancher : un battement de la page et un autre d’un Worker, envoyés au serveur pendant ce parcours.
- **`connector-cells.spec.mjs:51` sous WebKit : non reproduit**, cause non établie.
- **T103** : `livekit-client` 2.26.3 et LiveKit 1.14.1 restent au lot 89 ; le serveur les accepte.
- **T104** : passage coupé à `demarrage`, clé des visiteurs refaite par l’ancienne version, copie sans date sur certains disques. Ils demandent un vrai cluster.
- Une cellule quittée puis refusée pour un conflit, hors mode privé, garde son texte dans un message qui s’efface.
- Limite des modifications groupées (`rate_limited`) : encore comptée à la lecture après un arrêt du serveur.
- Écritures HTTP parties pendant une manche et reçues après elle : pas arrêtées, par exemple la cellule d’une copie liée. Défaut d’avant ce lot.
- Un stockage local déjà bloqué à l’ouverture laisse l’édition fermée sans message. Défaut d’avant ce lot.

## Décisions prises en autonomie

| Choix | Autres options | Raison, retour en arrière |
|---|---|---|
| Un texte privé arrivé trop tard est refusé et revient à son auteur : dans sa cellule, ou dans la fenêtre des textes refusés s’il l’a quittée | L’enregistrer en le masquant | Même retour que pendant la manche ; rien de perdu, rien de montré sans son accord. Champ `privateRound` ; la base applique alors ses propres règles de la manche (`writtenInPrivate`) |
| La marque est gardée dans le brouillon chiffré | En mémoire seulement | Un rechargement la perdait, et le texte se montrait |
| Une place lâchée se garde 5 s au plus | Sans limite | Un enregistrement refusé ne laisse pas un objet au mauvais endroit |
| Après un arrêt, chacun retrouve le débit de sa durée, oublié au bout de 10 s | Relever la limite de 120 par seconde | Un flot sans arrêt est toujours coupé |

## Page figée au clic droit : portée

Reproduit sur `fac3cc08`, sous Chromium et WebKit. Par simulation, environ 0,2 % des places de post-it et 1 % des tailles dessinées, par axe. L’enregistré est intact et le tableau s’ouvre ailleurs. Recharger n’a pas abouti dans l’essai ; fermer l’onglet et rouvrir marche sous Chromium. Sans rapport avec T106, dont le tableau est à des places entières, menu fermé.

## Relectures

`enterprise-security-reviewer`, deux agents différents. Première : trois importants et trois mineurs, corrigés. Seconde, sur les corrections : aucun bloquant ; création portant un texte privé, marque perdue quand la clé d’un tableau protégé se renouvelle, refus ancien qui faisait reculer un déplacement valide, liste sans borne chez les visiteurs, image ou dessin refait : corrigés, sans troisième relecture. Restent les deux défauts d’avant ce lot cités plus haut. **Une relecture humaine reste à faire.**

## Au gel

Retirer du guide d’installation les défauts connus corrigés ici, écrire la section 1.0.1 de `CHANGELOG.md`, passer la version dans `package.json`.
