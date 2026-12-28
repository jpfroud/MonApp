# Lot 117 · T145 — Téléphone, tablette, clavier et lecteur d’écran

**But.** Corriger les anomalies de l’enquête H, par remède commun. Version 1.0.5. Cette fiche a été écrite par la sous-session : elle n’existait pas dans le dépôt au départ.

**État.** Première tranche faite, en local, sans push (gel de la 1.0.4). Le reste est listé plus bas.

## Remèdes communs

- `src/touch/pinch-handover.ts` : ce qui se glisse par-dessus le tableau porte `data-yields-pinch`. Un second doigt lui envoie `pointercancel`, puis rend les deux doigts au canevas. Un élément nouveau qui se glisse au doigt doit porter cet attribut et abandonner sur `pointercancel`.
- `src/keyboard/keep-focus.ts` : au clavier seulement, un bouton désactivé reprend le focus dès qu’il se rallume ; désactivé pour de bon ou retiré, il le laisse à son voisin, sinon au tableau. Après un appui de souris ou de doigt, rien ne bouge.

## Corrigés, avec un essai rouge sans la correction

| Points | Essai |
|---|---|
| H12, H13, H14, H56, H57 | `pinch-over-objects` |
| H24, H26, H34, H36, H37, H81 (« Annuler »), H82 | `focus-kept` |
| H27, H28, H3 (`Ctrl` et `-`) | `focus-kept` |
| H9, H59, H60, H1 | `low-and-touch` |
| H16, H17 | `low-and-touch` |

## Couverts ou corrigés, sans essai propre

- Par la règle du focus : H25, H35, H48, H49, H52, H80, H101 à H105, H118, H125, H126. Non rejoués un par un.
- Code ou style changé, effet non rejoué : H15 (pincer sur une saisie), H2 (contraste élevé), H33 non fait, H40, H41, H42, H50, H61 (vrai iPhone à essayer), H63, H78, H95, H96, H100, H108, H109, H112, H116.

## Restent à faire

- Clavier et raccourcis : H46, H71 (à relire après le lot 102), H72.
- Téléphone et rotation : H19, H20, H21, H62, H120, K33 ; le texte des points K n’est pas dans les envois de l’enquête H.
- Tactile : H11, H18, H58, H79.
- Lecteur d’écran : H29, H83, H106, H107, K40.
- Affichage : H31, H75, H32, H76, H77.
- Cosmétiques : H22, H33, H39, H47, H54, H64, H65, H84, H86, H117 ; X tenu sous Firefox et `unasked-close:125`.
- Soupçonnés : H4 à H8, H30, H43, H51, H85, H87.

## Décisions prises en autonomie

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| Une règle générale pour le focus perdu | `aria-disabled` bouton par bouton | Une vingtaine d’endroits, et ceux à venir, avec un seul code | Retirer `keepFocus()` de `src/main.tsx` |
| Commentaires et « Question à choix » ne prennent le focus que s’ils sont ouverts au clavier | Toujours, comme Personnes | À la souris, le clavier reste au tableau, comme avant | `keyboardHeading` dans `src/App.tsx` |
| Sous 480 px de haut, l’aide du panneau d’outil est cachée | La garder | Elle prenait la place des tuiles | Fin de `tool-panel.css` |

