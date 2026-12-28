# Lot 126 · T149 — « Annuler » et « Rétablir », fin (1.0.5, puis 1.0.6)

**But.** Regard neuf sur le [lot 112](112-annuler.md) avant la 1.0.5, puis les numéros qu’il a laissés. Une seule garde, une seule mécanique.

**État.** Partie A faite, pas encore poussée. Partie B à faire, voir « Reprise ».

## Partie A

| Défaut | Avant | Essai, rouge avant |
|---|---|---|
| Graine 4413 | Un texte se remesure quand sa mise en forme change. Son déplacement groupé attendait l’ancienne hauteur : refusé, à l’annulation comme au rétablissement | `undo-not-stuck` |
| Une zone tracée autour d’un seul objet, objet supprimé par quelqu’un | L’étape ne partait plus et bouchait toutes les autres | `undo-left-alone` |
| Deux post-it mis en forme, un supprimé par quelqu’un | Même blocage | `undo-left-alone`, couleur et graisse |
| Objet passé d’une zone à une autre, la première verrouillée depuis | Refusé par le serveur, geste perdu | `undo-left-alone`, `stuck-step.test` |
| Post-it posé sur un tableau, annulé, puis supprimé par quelqu’un | « Rétablir » agrandissait le tableau sans le post-it | `undo-left-alone` |
| Une suite sans son geste | Un Ctrl+Z de trop pouvait partir | Lu dans le code, sans rouge avant ; `stuck-step.test` pour l’attente commune |

`loneStep` (`src/App.tsx`) : une étape groupée dont il ne reste qu’un objet part comme une écriture simple. `replayDropSize` : la garde d’un déplacement suit la taille actuelle, sauf si quelqu’un d’autre l’a donnée.

### Les deux rouges sous WebKit venaient des essais

- `grid-history-together:113` comptait deux messages reçus. Le changement de l’autre personne en donne déjà deux : la page reprenait parfois avant d’avoir annulé. L’essai attend maintenant le refus.
- `late-private-writing:135`, revu rouge une fois sur dix-neuf : la manche se fermait avant l’enregistrement de la note privée. Le texte n’était pas perdu, la page proposait « Copier le texte ». L’essai attend maintenant la note.
