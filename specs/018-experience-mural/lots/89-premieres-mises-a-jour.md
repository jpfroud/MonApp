# Lot 89 · T110 — Premières mises à jour de Dependabot

**But.** Donner un avis sur chaque PR de Dependabot, reprendre les bonnes pour la 1.0.1, régler ce qui fait du bruit, essayer en vrai la CI du [lot 85](85-ci-et-mises-a-jour.md).

## Avis du 26 décembre 2026

Aucune de ces PR n’annonce une faille corrigée dans Canevif.

| PR | Avis | Pourquoi |
|---|---|---|
| nº 2, `actions/setup-node` 7.2.0 | Fermer | Déjà dans `main` ; la PR est en conflit |
| nº 6, dix paquets | Déjà fermée, par Dependabot | Son groupe n’existe plus |
| nº 7, Node 26 dans le relais d’appels | Refuser | Canevif suit Node 24. L’essai des versions figées l’a refusée, comme prévu |
| nº 8, LiveKit 1.14.1 | Attendre T103 | Avec la nº 10, jamais seule. LiveKit passe de 9 failles hautes à 6 (lot 85) ; le relais est facultatif et jamais publié |
| nº 9, `jose` 6.3.1 | **Pris ici** ; ne pas fusionner la PR | Les 149 lignes de différence du code livré ont été lues : fonctions ajoutées, contrôle du destinataire d’un jeton plus strict |
| nº 10, `livekit-client` 2.26.3 | Attendre T103 | Notre serveur refuserait la reconnexion à un appel |
| nº 11, Playwright 1.66.0 | Attendre la 1.0.1 | Change les trois navigateurs d’essai : pas pendant une version de corrections |
| nº 12, `lucide-react` 1.91.0 | Refuser | Des icônes changent de dessin, rien n’est corrigé |

## Réglages

- **Node 26 passait** parce que Dependabot nomme l’image `library/node` dans `Dockerfile.call-relay`, et `node` dans `Dockerfile`. Les deux noms sont écartés.
- `livekit-client`, LiveKit et les mineures de `lucide-react` ne sont plus proposés jusqu’à une date écrite. Le ticket de surveillance rappelle cette date ; une exclusion sans date fait échouer le contrôle `outils`.
- Six PR ouvertes ensemble demandaient plus de deux cents travaux, pour vingt places. Les PR de Dependabot passent maintenant l’une après l’autre, dans une file où aucune n’est annulée (`queue: max`).
- La passe de Dependabot ne joue que neuf parcours navigateur à la fois, pour laisser des places à la surveillance. Une passe de nos propres PR peut encore la faire attendre.
- Tout cela n’agit qu’une fois dans `main`.

## Semgrep : trois mises à jour de sécurité impossibles

Dependabot a signalé neuf alertes, dont une haute, dans `mcp`, `opentelemetry-api` et `wcmatch`, puis échoué : Semgrep 1.187.0 exige ces versions. Cet outil ne tourne que dans la CI, sur notre propre code ; rien n’en part dans Canevif.

Semgrep passe à 1.190.0, qui règle `opentelemetry-api`. Il retient encore `mcp` et `wcmatch` : versions corrigées forcées dans `.github/outils/semgrep/forcees`. OSV ne trouve plus de faille dans le verrou. Ancienne et nouvelle versions lisent les mêmes 1230 fichiers et rendent les mêmes alertes : aucune sur Canevif, trois sur un fichier piégé.

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| Une file pour Dependabot | Moins de PR ouvertes | Une limite basse, remplie par des PR qui attendent, bloquerait les correctifs | `concurrency` de `product.yml` |
| Forcer `mcp` et `wcmatch` au-delà de ce que Semgrep demande | Laisser les alertes ouvertes | Le contrôle échoue si un fichier n’est pas lu, et le résultat est identique | Vider `forcees`, refaire le verrou |
| File réservée au robot par son compte | Par le nom de branche | Un dépôt copié peut choisir ce nom | – |
| Playwright après la 1.0.1 | Maintenant | Garder les mêmes navigateurs pour juger les corrections | Reprendre la PR nº 11 |

## Contrôles

- Sur PostgreSQL et Node 24, essais de connexion, d’appels et de CI : 242 joués, 241 réussis, 1 écart attendu et déjà connu. `pnpm check` et `pnpm build` passent, sous Node 22.
- `product.yml` accepté par l’analyseur officiel de GitHub (`@actions/workflow-parser`).
- Relecture de sécurité par un agent, en lecture seule : aucune faille tue trouvée ; quatre points importants. Trois corrigés, le quatrième écrit dans [mises à jour](../../../docs/operations/mises-a-jour.md) : un correctif de sécurité attend son tour, et comment le faire passer. Les corrections n’ont pas été relues.

## Automatisation, essayée en vrai

- **Refus de fusionner, branche non protégée :** passe 52005982539, quatre PR npm refusées pour ce motif.
- **Refus après la protection de `main` :** passes 52010125638 et 52010151026, réveillées seules par la fin d’une CI de Dependabot. Mineures, paquets réservés et CI inachevée sont nommés.
- **Fusion d’un correctif :** jamais jouée. Aucune PR ouverte n’est faite de seuls correctifs permis.
- **Ticket de surveillance :** passe 52005980468, lancée à la main sur `main`, en cours : elle a attendu derrière six passes de Dependabot.
- **Réveil planifié :** pas encore observé ; le premier est attendu le 27 décembre à 3 h 41 UTC.
- **Règle de `main` :** aucune approbation demandée, le propriétaire seul peut donc fusionner. Lu dans la règle et la [documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets), pas encore essayé.
