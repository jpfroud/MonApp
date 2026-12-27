# Lot 91 · Geler et préparer la 1.0.1

**But.** Tâche T112. Remplacer au plus vite la 1.0.0, où un clic droit sur certains objets fige la page ([lot 88](88-version-1-0-1.md)), avec les mêmes contrôles que pour elle. Contenu : lots 88, 89 et 90, la neige comprise, gardée sur décision du pilotage. Le bouton et la fusion restent au propriétaire.

**État.** Gelée sur `65ec8853`, prête au bouton du propriétaire dès que la tête de la PR nº 13 est verte.

## Gels

- **Premier, `5443d459`, défait.** Passe `52015774399` : `auto-grid-area.spec.mjs:250` rouge sous Chromium et Firefox. Régression du lot 88 : une note lâchée dans une grille restait montrée aux autres à l’endroit du lâcher, 10 s au plus, sans perte. Corrigée dans `65ec8853`.
- **Second, `65ec8853`.** Passe `52022971415`, verte entière du premier coup, 34 travaux sur 34. Image `sha256:5e6fc9d1c6f50044c839c32f7668152a38b0b16a8f66ab71d6f836a9890018f6`, passe `52026876145`.

**Troisième échec du premier gel**, `drag-from-toolbar.spec.mjs:74` sous WebKit : un outil glissé depuis la barre, 100 ms après une création, n’a rien posé. 89 répétitions réussies, dont 25 avec un direct ralenti de 250 ms. Cause non établie, suite dans T113.

## Essais réels, sur l’image du second gel

| Depuis | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| 1.0.0, `-MettreAJour` puis retour et reprise | Réussi | Réussi | Réussi, 0 refus |
| 1.0.0, ligne à coller puis retour et reprise | Réussi | Réussi | Réussi, 0 refus |
| 1.0.0, tables comparées à chaque passage | 228 identiques | 228 identiques | 228 identiques |
| Plus longue coupure | 18 à 20 s | 7 à 23 s | 0,2 s d’attente |
| `4b48470`, `17b1daa`, 1.0.1, effacement, retour | Réussi, sans `17b1daa` | Réussi | Réussi |
| `17b1daa`, ligne à coller puis retour et reprise | Réussi | – | – |

- **Clic droit**, `scripts/agent/essais/clic-droit.mjs` : la place connue fige la 1.0.0 ; la 1.0.1 répond, à cette place et à six autres tirées au sort.
- **Page restée ouverte**, `page-ouverte.mjs` : elle continue après un changement de serveur entre 1.0.0 et 1.0.1, dans les deux sens.
- Installation neuve, HTTPS, image, sauvegarde et commandes OpenShift imitées : réussis.
- **Failles.** CVE-2026-146838 seule, couverte par EXC-06. Image PostgreSQL inchangée : les 17 failles d’EXC-07, aucune autre haute ou critique.
- **Bouton**, joué contre le vrai GitHub sans rien publier, sur une fusion simulée de la PR nº 13 : tout passe, étiquette `v1.0.1` prévue sur `65ec8853`. Avant la fusion, elle ne le serait pas.

**Pas prouvé.** Vrai Windows avec Docker Desktop, vrai OpenShift, plusieurs nœuds. Les 120 personnes avec pannes n’ont pas été rejouées. La mise en ligne elle-même est au propriétaire.

## Relectures

`65ec8853`, relu par deux agents neufs : rien de bloquant. Restent trois défauts d’affichage brefs et sans perte, vus dans le code : deux gestes rapides sur un même objet, un état complet reçu après le geste, plus de 28 objets déplacés à la fois. **Une relecture humaine reste à faire.**

## Décisions prises en autonomie

| Choix | Autres options | Raison, retour en arrière |
|---|---|---|
| Geler `65ec8853`, pas la tête de la branche | Geler la tête | Même application ; sa passe était déjà avancée |
| Laisser les correctifs des lots 92, 93 et 94 à la version suivante | Attendre | Heure limite du pilotage ; défauts déjà dans la 1.0.0, écrits dans le guide |

## Ordre des gestes du propriétaire

1. PR nº 13, **CI Success** verte : **Create a merge commit**. Jamais « Squash » : le commit gelé ne serait plus dans l’histoire de `main`, et le bouton refuserait.
2. Aussitôt après, sans fusionner autre chose : **Actions**, **Publier une version**, branche `main`.
