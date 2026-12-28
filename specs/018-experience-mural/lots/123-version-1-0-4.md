# Lot 123 · T136 — Préparer la 1.0.4

**But.** Relire ensemble les lots 101 à 109, corriger, éprouver, puis geler la 1.0.4 avec la rigueur de la [1.0.3](100-version-1-0-3.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Relue et corrigée. Reste : passe entièrement verte, puis gel et essais de l’image.

## Relecture de l’ensemble

Trois agents neufs en lecture seule, page, serveur et sécurité, sur tout ce qui sépare la 1.0.3 de la 1.0.4. **Un bloquant et cinq importants, corrigés.**

| Corrigé | Déjà en 1.0.3 | Essai rouge sans le correctif |
|---|---|---|
| **Bloquant.** Annuler, rétablir, ou supprimer une ligne avec son contenu : un lot refusé pour garder le travail d’une autre personne se refaisait objet par objet, et l’effaçait | Oui, sans garde ; la 1.0.4 disait en plus « Rien n’a été modifié » | `grid-history-together`, `table-contents` |
| Écriture fermée un instant (session renouvelée, vote) : le brouillon de la grille du volet se perdait | Oui | `unsaved-writing` |
| Déconnexion voulue dans un autre onglet : le texte en cours restait affiché sur l’écran de connexion | Non | `unsaved-writing` |
| Mise à jour à plusieurs pods : une session de la 1.0.3, portée par un pod ancien, était refusée par le pod neuf qui tient le tableau | Non | `sign-in-shares`, et vraie 1.0.3 (`pages-croisees`) |
| Longue file de gestes : une liste refusée pour débit repassait après la suivante | Non | `seen-writes` |
| API par jeton et participation : plafonds comptés par réseau, comme les autres entrées | Oui | `activity-audience-limits` |
| Accusé perdu entre une 1.0.3 et une 1.0.4 : écriture de cellules enregistrée, annoncée refusée | Non | `table-rich-cell-runtime` |
| Message repris d’une file : le bail du tableau se vérifie comme à l’arrivée | Oui | – |
| La restauration dit que mots de passe et identités associées reviennent aussi | Oui | – |

**Trouvé par la CI, pas par les relectures** : ranger une zone avec son contenu détachait ce contenu (lot 108, jamais publié). Corrigé, essai `canvas-packing`.

## Les deux causes à établir

- **`canvas-comment-threads:391`** : l’essai. Il comptait la pastille du brouillon pour celle du commentaire, puis cliquait dans la bulle encore ouverte. Un menu ouvert ailleurs pendant l’envoi reste bien ouvert : essayé. Playwright 1.66.1, qui n’y était pour rien, est reprise ici ; la PR nº 11 peut se fermer.
- **`pod-trials`, 15,8 s** : la machine d’essai saturée. **Pas revu à cette valeur.** Quand un tableau change de pod, ses 120 pages reviennent ensemble par le relais. Sous trois fois la charge, jusqu’à 54 liaisons à la fois dépassent leurs 2 s et recommencent ; une page qui ne trouve pas son pod en 9 s recommence encore. Sur plus de 150 remplacements de pod, attente la plus longue : 9,3 s sous cette charge, 0,8 s sans elle, aucune écriture perdue. Ouvrir les liaisons par seize réduit les reprises de dix fois, mais pas l’attente : essayé, non gardé.

## Page d’une version, serveur de l’autre

Vraie 1.0.3 (`1f56e3ed`) et 1.0.4, HTTPS, dans les deux sens : `scripts/agent/essais/pages-croisees.spec.mjs`.

- Déplacer, supprimer et écrire pendant l’arrêt : tout s’enregistre sur l’autre version, **y compris après la reconnexion demandée en HTTPS**.
- Direct, annulation, puis série privée de 60 post-it, révélée et vue par l’autre personne : réussis.
- Deux pods de versions différentes, pages et pannes au hasard (`STORM_AUTRE`) : voir « Bancs ».
- Une fenêtre jamais ouverte avant la mise à jour ne s’ouvre pas dans une page ancienne. La page propose de recharger. Même comportement qu’avant.

## Après la mise en ligne, un vrai Windows

`.github/workflows/version-en-ligne.yml`, appelé par le bouton après la publication. PowerShell 5.1 et 7 : la ligne à coller télécharge, vérifie et décompresse, puis s’arrête à la question « Comment l’installer ? ». `mise-a-jour.ps1` lit la liste des versions sous l’ancien et le nouveau nom. Rien n’est installé ; droit de lecture seul, actions épinglées.

Joué sur la 1.0.3 en ligne, passe `52250633130` : **réussi**. GitHub répond 301 pour l’API comme pour le téléchargement. La phrase inexacte de la 1.0.3 sur le renommage est corrigée.

## Rouges de la passe `52250633189`, causes établies

| Rouge | Cause |
|---|---|
| `canvas-packing` | Défaut du lot 108, ci-dessus |
| `sticky-clear`, `sticky-frame-drop`, `diagram-frame-move` | Le renvoi dit maintenant ce que son auteur voyait (lot 104) ; l’essai le vérifie à part |
| `slow-results`, trois | L’objet changé par une autre personne n’est plus supprimé (lot 104) ; l’essai attendait l’inverse |
| `languages-files`, `random-gestures` | La fenêtre demande avant de jeter une saisie (lot 102) ; l’essai et le banc y répondent |
| `new-area-table-typing` | La touche attend la note de grille au lieu de se perdre (lot 108) |
| `sticky-selection-fill` | Un panneau ouvert à la souris rend le clavier au tableau (lot 101) |
| `kanban`, Firefox | L’essai lisait l’envoi avant que Firefox ne l’annonce |
| `long-gestures` | L’essai retirait parfois l’accès après la lecture ; il le retire toujours pendant |

## Décisions prises en autonomie

| Choix | Autre option | Pourquoi, et comment revenir |
|---|---|---|
| Une déconnexion voulue oublie les textes de tous les onglets | Les montrer sur l’écran de connexion | Règle déjà suivie pour les saisies gardées. Revenir : `watchDepartures` dans `App.tsx` |
| Une liste de gestes au-delà du débit attend au serveur | La refuser, comme avant | L’ordre des gestes reste celui de leur auteur. Revenir : `awaitCredit` |
| La session d’avant n’est reconnue que portée par un autre pod | La reconnaître partout pendant la mise à jour | La protection du lot 109 vaut pour toute arrivée directe |

## Reste

- Retour en 1.0.3, puis nouvelle 1.0.4, sur un navigateur partagé : une session de la première 1.0.4, encore valable, peut revenir. Se déconnecter avant un retour.
- 110 visiteurs qui écrivent tous sur 1 000 objets : au-delà de 200 ms, voir « Bancs ».
- Une relecture humaine de la sécurité reste à faire.
