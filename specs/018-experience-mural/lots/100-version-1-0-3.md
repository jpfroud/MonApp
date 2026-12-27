# Lot 100 · T123 — Préparer la 1.0.3

**But.** Relire ensemble les lots 98 et 99, corriger, puis geler la 1.0.3 avec la rigueur de la [1.0.2](97-version-1-0-2.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Étape 1 finie sur `7ae1d12c`. Rien n’est gelé : le gel attend le message du pilotage.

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

Un troisième agent a relu ces corrections : aucun bloquant, un important corrigé (motif faux quand les droits changent), deux mineurs corrigés. Laissé : « Rétablir » ferme une cellule vide même s’il n’y a rien à rétablir, comme « Annuler » le faisait déjà.

## Bancs, graines nouvelles

- **Croquis au hasard**, banc nouveau : `sketch-storm`. Deux personnes, manche avec ou sans auteurs, coupure, lenteur, post-it changé ailleurs, doigt encore posé. Règle : chaque trait se retrouve une fois et une seule, et aucun ne se montre pendant la manche. Graines 3101, 3202 et 3203 en entier, 38 croquis, avant les dernières corrections : aucune perte, aucun double. Version courte, dans la suite, sur le code corrigé et sous les trois moteurs : réussie.
- **Gestes au hasard**, avec l’option nouvelle `--outils`, qui glisse des outils depuis la barre et insiste sur annuler et rétablir : aucun outil resté collé, aucune page figée. 32 parcours sous Chromium, puis 16 sous Firefox et WebKit, ces derniers sans écart. Un défaut corrigé : dans une cellule vide, « Rétablir » au clavier ne faisait rien, sans message (`table-cells`).
- **À plusieurs**, quatre pages, deux pods, trente tours : graines 1101 à 1110, puis 1111 à 1114 tournées vers annuler et rétablir. Douze sans défaut. **1101 et 1102** : une page rechargée en plein mauvais réseau ne s’est pas rouverte dans le temps donné par le banc. Rejouée seule, 1101 passe ; 1102 recommence, chez une autre personne : ses fichiers sont coupés sans cesse, et la page finit sur « Canevif tarde à s’ouvrir. Patientez un peu, puis rechargez la page. », comme prévu. Le banc ne recharge plus ensuite : les textes tapés juste avant n’ont donc pas pu être vérifiés sur cette page. Aucune erreur dans la page, aucune écriture reçue perdue.

**Trouvé, pas corrigé** : après une longue suite d’étapes mêlées, tout annuler puis tout rétablir n’arrive pas toujours au même tableau. Graines 3107, 3108 et 3112, sans objet de départ, `--outils --gestes 60`. Une fois, le texte d’une note annulée ne revient pas : la page rétablit le texte avant la note. **Les trois se rejouent à l’identique sur le code de la 1.0.2** : ce n’est pas une régression. Cause non établie ; écrit dans les défauts connus du guide.

## Faille CVE-2026-155333, `vim` de l’image PostgreSQL

Hors d’EXC-07. **Aucune exception ajoutée : le propriétaire décide, par écrit.**

- **Dans l’image** : `vim-minimal` et `vim-data` 9.1.083-26. Un programme, `/usr/bin/vi`, avec ses noms `ex`, `rvi`, `rview` et le script `view`.
- **Le code fautif n’y est pas** : la faille est dans `ft.vim`, d’après l’avis de l’éditeur. L’image n’a ni ce fichier, ni `filetype.vim`, et son `vi` est compilé sans le langage de `vim` (`-eval`). Essayé avec un dossier au nom piégé, sans réseau : rien ne s’exécute.
- **Qui peut lancer `vi`** : seule une personne qui ouvre déjà un terminal dans le conteneur. Rien ne le lance dans nos scripts ni dans ceux de l’image ; en service, seuls les processus de PostgreSQL tournent.
- **À travers Canevif : aucun chemin trouvé.** Aucun compte de la base n’a le droit de lancer un programme, et Canevif n’en demande aucun.
- **Le neutraliser sans changer d’image** : possible en montant `/dev/null` sur `/usr/bin/vi`. Essayé avec Docker : PostgreSQL démarre, les cinq commandes sont refusées. Sur Kubernetes, un fichier vide monté de la même façon : pas essayé. L’alerte resterait affichée, car le paquet reste dans l’image. Le retirer vraiment demande notre propre image.

## Page de la version, à recopier au gel

**Mise à jour conseillée à tous.** Un croquis ou un texte de cellule ne se perd plus. PostgreSQL ne change pas.

- **Croquis de post-it** : si le mode privé commence, vos traits deviennent des dessins privés ; si la liaison tombe, la page les garde et propose de les poser.
- **Tableau de cellules** : plusieurs textes refusés à la suite reviennent tous. « Rétablir » marche aussi dans une cellule vide.
- **Mode privé sans auteurs** : un texte ou un croquis repris prend un papier et une encre ordinaires.
- **Rétablir** : une copie dont on a changé le type revient dans ce type.
- **Mots** : « post-it » partout en français, « sticky note » partout en anglais.

À retirer de la page de la 1.0.2 : « Se perd encore : les traits d’un croquis ». À ajouter, selon la décision du propriétaire : CVE-2026-155333.
