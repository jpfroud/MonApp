# Lot 95 · T118 — Relecture défensive de l’application

**But.** Demande du propriétaire, 26 décembre 2026 : « Continue en autonomie cette nuit. Si tu n’as plus rien à faire, continue à chercher et corriger des défauts. » Domaine : droits, fuites, entrées hostiles, retrait d’un droit en cours de route. Sur des serveurs jetables et des données inventées.

## Résultat

**Table des droits.** [`access-table.mjs`](../../../tests/support/access-table.mjs) nomme chaque route et chaque message en direct, avec le moindre rôle servi. Les essais la jouent entière :

| Essai | Ce qu’il joue |
|---|---|
| [`access-matrix`](../../../tests/product/access-matrix.test.mjs) | chaque route, par : personne, session fermée, compte suspendu, visiteur, connecteur, autre organisation, administration générale, membre de l’espace, lecteur, commentateur, éditeur, animateur, propriétaire |
| le même, seconde partie | liens de visite et jetons de connecteur : valables, expirés, retirés, quittés, sur un autre tableau |
| [`access-live`](../../../tests/product/access-live.test.mjs) | chaque message d’une page de membre, par chaque rôle trop bas, puis par le moindre rôle admis |

Un refus doit nommer le droit qui manque, ou cacher le tableau ou l’espace : un simple « objet introuvable » compte comme une faute. Il ne doit rien écrire. Une adresse, une rubrique, une méthode d’une rubrique de tableau ou un message nouveau fait échouer l’essai tant qu’il n’est pas rangé. **Aucun accès indu trouvé.**

**Corrections.** Chacune a un essai qui échoue sans elle.

| Ce qui change | Essai |
|---|---|
| Le serveur referme ses fichiers dès qu’un envoi se termine ou s’interrompt | `file-descriptors` |
| Les textes longs et les contours en tirets s’affichent plus vite | `hostile-contents` |
| Un texte collé avec un caractère nul s’enregistre | `null-character` |
| Une étiquette ou un croquis écrit en mode privé est refusé s’il arrive après. La page rend l’étiquette à son auteur ([lot 97](97-version-1-0-2.md)) ; un croquis en cours est perdu, défaut connu du guide | `late-private-writing` |
| Un partage retiré ou un statut changé pendant la préparation d’une réponse est relu avant l’envoi | `late-rights` |

Le détail sera ajouté ici après la publication d’une version qui contient ces corrections.

**Essais à grand nombre.** Environ 20 000 demandes HTTP malformées, 19 000 objets inhabituels suivis de toutes les lectures du tableau, 11 000 messages de membre, 114 de visiteur et 20 requêtes brutes : aucun arrêt du serveur. Les seules adresses qu’il appelle viennent de ses réglages.

**Contrôles.** Suite produit entière le 2026-12-27, sur la version finale : 3 967 essais, 3 904 réussis, 58 ignorés dans ce conteneur, 5 écarts attendus de l’outil d’essai. Douze parcours sous les trois moteurs, avant les dernières retouches du serveur : 161 sur 162, le dernier passe trois fois sur trois rejoué seul. CI non jouée. Trois relectures par des agents neufs.

## Reste

- **Publication.** Accord écrit du propriétaire le 27 décembre 2026, « Oui pour l’envoi », pour la branche de travail puis la 1.0.2.
- **Question TM-047, au propriétaire.** Pendant un mode privé, un visiteur qui modifie peut encore relire les totaux d’un vote déjà terminé, alors que notre règle écrite dit que tout lui est refusé à ce moment-là. Faut-il le laisser les relire (conseillé : ils étaient visibles avant et le redeviendront), ou les cacher jusqu’à la fin ?
- La table signale une rubrique nouvelle d’espace ou de salon, pas une méthode nouvelle sur une rubrique existante.
- Éteints dans la table, et couverts par leurs propres essais : transcription, partage par adresse (sans HTTPS), troisième version du verrou d’animation.
- `access-live` vérifie qu’un rôle admis n’est pas refusé, pas que la commande aboutit : les essais de chaque fonction le font.
- Une personne doit encore relire ces corrections et estimer les risques restants.

## Décisions prises en autonomie

- **Caractère nul : remplacé par « � » à l’entrée de PostgreSQL**, comme la base le lisait déjà dans un JSON. Autre option : refuser le texte, au risque de bloquer un collage. Retour : la ligne `sent` de `server/postgres/connection.mjs`.
- **Tirets : 10 000 au plus par contour**, plus longs au-delà. Une zone de moins de 6 000 points de côté garde les siens. Retour : `mostDashes` dans `server/frame-appearance.mjs`.
- **Limite de taille au serveur : essayée, puis retirée.** La relecture a montré qu’elle gênait des objets légitimes, comme un filet très mince venu d’un import, et la fin d’un mode privé. L’affichage étant corrigé à la source, elle apportait peu. À reprendre, si besoin, avec un essai par import et par annulation.
- **Un mot de plus de 200 caractères ne se réunit plus au signe qui le suit** en fin de ligne. Retour : `longestKept` dans `src/french-signs.ts`.
