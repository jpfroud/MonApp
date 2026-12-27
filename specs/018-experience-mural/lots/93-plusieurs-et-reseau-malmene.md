# Lot 93 · Plusieurs personnes, réseau malmené

**But.** Tâche T115. Trouver et corriger ce qui se perd, se double, se montre faux ou diffère entre plusieurs personnes, quand le serveur ou le réseau vont mal. Demande du propriétaire, 26 décembre 2026 : « Si tu n’as plus rien à faire, continue à chercher et corriger des défauts ».

## Le banc

`tests/browser/together-storm.spec.mjs`, avec `storm-support.mjs` (pods, réseau, relevé des pages) et `storm-play.mjs` (gestes, puis jugement).

- Deux à cinq pages Chromium réelles, membres et visiteurs, sur deux pods réels et une base PostgreSQL de service. Chaque page passe par son propre relais.
- Gestes au hasard : écrire, déplacer, créer, copier, relier, colorer, supprimer, annuler, rétablir, deux objets à la fois.
- Accidents : réponses retardées de 0 à 5 s, connexions coupées, page hors ligne, rechargée ou endormie, pod figé de 0,4 à 12 s, tué ou arrêté puis remplacé.
- La personne propriétaire lance et termine des manches privées et des votes, retire et rend le droit d’écrire.
- À la fin : mêmes objets sur chaque page, au serveur et en base ; chaque écriture reçue est en base à son rang ; chaque texte tapé est enregistré, ou rendu à son auteur ; aucun effacé par quelqu’un d’autre ; aucun texte privé reçu avant la fin de sa manche.
- La graine rejoue les mêmes choix, pas l’heure exacte des réponses : un défaut peut demander plusieurs passages.

Version courte dans la suite, graine 1, Chromium seul. Version longue :

```bash
STORM_SEEDS="201 202" STORM_TURNS=30 STORM_MEMBERS=3 STORM_VISITORS=1 STORM_REPORT=/tmp scripts/agent/browser-suite.sh together-storm
```

## Corrigé, avec un essai qui échoue sans le correctif

Du plus gênant au moins gênant.

| Défaut | Cause | Essai |
|---|---|---|
| Visiteur : les lettres tapées pendant une coupure se perdaient sans un mot, le reste s’enregistrait | Le champ passait en lecture seule ou se fermait dès que la liaison tombait, ou que le tableau était relu sans elle | `visitor-outage.spec.mjs` |
| Visiteur au réseau lent mis dehors avec « Ce lien a expiré ou a été retiré » | Une liaison muette 5 s, une lecture de base en échec ou un débit dépassé envoyait « accès terminé » | `visitor-outage.spec.mjs`, `visitor-live-projection.test.mjs` |
| Objet, sélection ou zone qui revient à sa place si la liaison tombe pendant le geste ; flèche perdue sans un mot | Le geste gardait la preuve prise en ligne et se refusait sans elle | `cut-while-dragging.spec.mjs` |
| Flèche perdue si quelqu’un modifie l’objet de départ pendant le tracé | Même garde, faite pour la suite proposée dans le vide | Même parcours |
| Vote arrivé après la clôture : la personne croyait avoir voté | Le refus effaçait le bulletin | `voting.spec.mjs` |
| Écran de connexion montré à une personne dont la session est valable, si le serveur manque ou tarde plus de 8 s à l’ouverture | « Qui suis-je ? » sans réponse valait « personne » | `server-unreachable.spec.mjs` |
| Page blanche quand un pod meurt pendant le chargement ; « Réessayer » menait à l’accueil et faisait perdre son lien au visiteur | Rien dans la page d’entrée ; adresse fixe | `load-failure.spec.mjs` |
| Objet déplacé deux fois de suite : les autres le voyaient revenir un instant à la première place | Le premier mouvement, en train de se retirer, reprenait la main | `motion-drawing.test.mjs` |
| « Failed to fetch » affiché tel quel | Message technique du navigateur montré à l’ouverture d’un tableau et dans les volets | `server-unreachable.spec.mjs` |

Tous ces défauts sont dans le code de la 1.0.1. Les deux premiers sont aussi dans celui de la 1.0.0 ; les autres n’y ont pas été cherchés.

## Le lot 88 mis en défaut

T105 et T108 ont tenu. T107 avait un reste : deux déplacements rapprochés du même objet, corrigé ici.

## Pas corrigé

- **Geste d’un visiteur pendant une coupure** : un objet déplacé, un trait ou une forme en cours est abandonné. Un visiteur n’écrit pas hors ligne, c’est le choix d’origine ; seul le texte est gardé.
- **Note tirée vers une zone en grille** quand la liaison tombe : elle revient, avec le message « Attendez que la zone soit prête pour reprendre ce déplacement. »
- **Fenêtre des textes rendus** : elle peut s’ouvrir pendant la frappe et avaler les dernières lettres. Le texte rendu y est jusque-là.
- **Aperçu du geste d’un autre** : si la liaison de la personne qui déplace, ou de celle qui regarde, tombe, l’objet revient à sa dernière place enregistrée, puis saute à la nouvelle au retour. C’est la plupart des 24 retours en arrière peints relevés sur 68 parties.
- **Retour en arrière sans coupure, cause non établie** : au moins une fois (graine 606, `STORM_FOCUS=undo`), un objet déplacé par un visiteur a paru à l’arrivée, puis a rejoué son trajet depuis le départ pendant environ 0,3 s. Pas revu en 18 parties courtes, ni en 8 000 lectures simulées de `object-motions.ts`. La place enregistrée est juste.
- **Espace avalée** : note double-cliquée pendant que la précédente s’enregistre encore ; si la frappe commence par une espace, elle est prise pour un déplacement de la vue, et les mots se collent (« b15c22 »). Vu une fois. Cause : `typedAhead` (`src/typing/typed-keys.ts`) ne sait pas que la note a été demandée.
- **Retour après `ready`** : une liaison visiteur que le serveur fermerait aussitôt après chaque ouverture se reprendrait toutes les 300 ms. Aucun cas connu ; remarque de relecture.

## Déjà couvert, pas rejoué au hasard

Présentation, suivi et groupes pendant une coupure ou un redémarrage (`workshop-restart`, `visitor-stage`, `people-follow`), import dont la réponse se perd (`board-batch-import`). Restaurer une version crée un autre tableau : rien à départager entre deux personnes.

## Jamais essayé ici

Firefox et WebKit dans le banc, vrai cluster, téléphone, plus de cinq pages.

## Décisions prises en autonomie

| Choix | Autres options | Raison, retour en arrière |
|---|---|---|
| Le champ d’un visiteur reste ouvert pendant la coupure ; s’il le quitte avant le retour, son texte lui revient en brouillon | L’envoyer au retour, comme pour un membre | Rien ne part à l’insu d’un visiteur dont le droit a pu changer ; même règle qu’avant |
| Une liaison visiteur en échec se ferme (1013) au lieu d’« accès terminé » | Garder l’annonce | L’admission relit le droit à chaque retour ; seul un droit vraiment fini se dit |
| Un geste coupé se garde sans changer de zone | Le refuser en le disant | Même résultat qu’un geste fait hors ligne |
| Le banc court entre dans la suite sous Chromium seul | Le garder à la main | 35 à 40 secondes ; chaque défaut trouvé a son propre essai sous les trois moteurs |

## Contrôles

- Suite Chromium entière, 572 fichiers, jouée ici sur `f93b6657` : 2 946 réussis, 0 échec, 3 ignorés.
- Suite serveur, 640 fichiers, en deux fois (le conteneur a redémarré entre les deux) : aucun échec hors des écarts attendus avec SQLite. `pod-trials` passe seul et à deux fichiers à la fois ; à côté de trois autres fichiers lourds il échoue, faute de processeur (attente médiane 331 ms au lieu de 16 ms avant tout accident).
- Fichiers d’essai touchés joués sous Chromium, Firefox et WebKit. Suites entières sous Firefox et WebKit : pas jouées, laissées à la CI.
- Banc : plus de 150 parties, graines 1 à 3, 11 à 57, 101 à 121, 201 à 212, 301 à 321, 401 à 415, 501 à 516 (cinq pages, trois pods), 601 à 616, 701 à 743. Aucun écart final entre pages, serveur et base ; aucune écriture confirmée perdue ou doublée ; aucun texte privé reçu avant la fin de sa manche.

Relectures par `enterprise-security-reviewer`, trois agents neufs : aucun bloquant ; trois importants et des mineurs corrigés, sans troisième relecture. **Une relecture humaine reste à faire**, surtout sur `server/visitor-live.mjs` et sur la lecture de session à l’ouverture (`src/App.tsx`), relue à part : une issue de secours et une reprise sans recharger ajoutées, sans seconde relecture.

