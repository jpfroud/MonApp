# Lot 100 · T123 — Préparer la 1.0.3

**But.** Relire ensemble les lots 98 et 99, corriger, puis geler la 1.0.3 avec la rigueur de la [1.0.2](97-version-1-0-2.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Étape 1 en cours. Rien n’est gelé.

## Relecture de `71273bfd..679a75ff`

Deux agents neufs en lecture seule, produit et sécurité. Aucun bloquant.

| Corrigé | Cause | Essai qui échoue sans le correctif |
|---|---|---|
| **Texte de cellule perdu** : trois cellules refusées d’affilée | La fenêtre des textes rendus ne comptait comme ouverte qu’au rendu suivant | `table-cell-text-bar` |
| **Tableau impossible à quitter**, sans croquis ouvert : droits changés pendant qu’un croquis remplaçait un texte | L’envoi abandonné ne prévenait personne ; la page l’attendait sans fin | `sketch-kept` |
| Croquis enregistré, réponse perdue, puis droits changés : la page le proposait encore, en double | Comparé au croquis d’ouverture seulement | `sketch-kept` |
| Manche sans auteurs : un croquis repris gardait l’encre et l’épaisseur du post-it, un texte repris son papier et sa taille | Seule la place était changée. Pour le texte, déjà dans la 1.0.2 | `sketch-kept`, `private-workshop` |
| Croquis devenu privé : le refus du serveur cachait le message qui le dit | Second message sur la même réponse | `sketch-kept` |
| Double-clic, puis clic dans le vide pendant un enregistrement : le raccourci suivant devenait un « texte non ajouté » | Rien de choisi passait pour la note demandée | `typing-burst` |
| « A private sticky note must be a sticky note or an object » | Traduction | – |

**Dit, pas empêché** : si un dessin privé était arrivé au serveur sans que la page le sache, le reposer le signe. Le message prévient : « Reposé, il portera votre nom. »

## Reste

- pnpm est fixé par sa version, sans empreinte dans le dépôt. Situation d’avant ce lot ; sa signature a été vérifiée au lot 99.
- Accès retiré pendant un croquis : la page se ferme avec un message ; pas d’essai propre.
- Une relecture humaine reste à faire, surtout le mode privé.

## Bancs, graines nouvelles

- **Croquis au hasard**, banc nouveau : `sketch-storm`. Deux personnes, manche avec ou sans auteurs, coupure, lenteur, post-it changé ailleurs, doigt encore posé. Règle : chaque trait se retrouve une fois et une seule, et aucun ne se montre pendant la manche. Graines 3101, 3202 et 3203 en entier, 38 croquis : aucune perte, aucun double. Une version courte est dans la suite.
- **Gestes au hasard**, avec l’option nouvelle `--outils`, qui glisse des outils depuis la barre et insiste sur annuler et rétablir : aucun outil resté collé, aucune page figée. Un défaut corrigé : dans une cellule vide, « Rétablir » au clavier ne faisait rien, sans message (`table-cells`).

**Trouvé, pas corrigé** : après une longue suite d’étapes mêlées, tout annuler puis tout rétablir n’arrive pas toujours au même tableau. Graines 3107, 3108 et 3112, sans objet de départ, `--outils --gestes 60`. Une fois, le texte d’une note annulée ne revient pas : la page rétablit le texte avant la note. **Les trois se rejouent à l’identique sur le code de la 1.0.2** : ce n’est pas une régression. Cause non établie ; écrit dans les défauts connus du guide.

## Faille CVE-2026-155333, `vim` de l’image PostgreSQL

Hors d’EXC-07. **Aucune exception ajoutée : le propriétaire décide, par écrit.**

- **Dans l’image** : `vim-minimal` et `vim-data` 9.1.083-26. Un programme, `/usr/bin/vi`, avec ses noms `ex`, `rvi`, `rview` et le script `view`.
- **Le code fautif n’y est pas** : la faille est dans `ft.vim`, d’après l’avis de l’éditeur. L’image n’a ni ce fichier, ni `filetype.vim`, et son `vi` est compilé sans le langage de `vim` (`-eval`). Essayé avec un dossier au nom piégé, sans réseau : rien ne s’exécute.
- **Qui peut lancer `vi`** : seule une personne qui ouvre déjà un terminal dans le conteneur. Rien ne le lance dans nos scripts ni dans ceux de l’image ; en service, seuls les processus de PostgreSQL tournent.
- **À travers Canevif : aucun chemin trouvé.** Aucun compte de la base n’a le droit de lancer un programme, et Canevif n’en demande aucun.
- **Le neutraliser sans changer d’image** : possible en montant `/dev/null` sur `/usr/bin/vi`. Essayé avec Docker : PostgreSQL démarre, les cinq commandes sont refusées. Sur Kubernetes, un fichier vide monté de la même façon : pas essayé. L’alerte resterait affichée, car le paquet reste dans l’image. Le retirer vraiment demande notre propre image.
