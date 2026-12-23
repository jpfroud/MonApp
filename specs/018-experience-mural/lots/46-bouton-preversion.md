# Lot 46 · Bouton « Publier une préversion »

**But.** Le propriétaire publie lui-même une préversion depuis GitHub, en un clic, avec la même page que `recette-canevif-856a63a`. Sa demande du 23 décembre 2026 : « il faut ajouter un bouton 1 clic dans les github action pour créer une préversion moi même facilement ».

**Pourquoi.** GitHub refuse aux sessions de créer une publication (403). Ce n’est pas à contourner : **seul le propriétaire appuie**. Aucune session ne lance ce flux, et il n’a pas d’autre déclencheur que le bouton (`workflow_dispatch`) : ni push, ni étiquette, ni horaire.

**Contrainte.** GitHub n’affiche le bouton que si le fichier est sur la branche par défaut, `codex/monapp-apercu`, où les sessions ne poussent pas. Donc deux fichiers :
- le flux complet, réutilisable (`workflow_call`), sur `codex/canevif-suite-v3` ;
- un appel d’une quinzaine de lignes, à poser une seule fois par le propriétaire sur la branche par défaut. Le lui donner par une adresse GitHub « nouveau fichier » préremplie. Il appelle le flux de la branche de travail et ne change plus ensuite.

1. **Choix proposé**, une seule liste : « Dernière préversion contrôlée » par défaut (le commit de `PREVERSION_COMMIT`), ou « Dernier état du développement, non contrôlé ». Aucun champ libre.
2. **Fichiers** : les quatre de `scripts/agent/preversion.sh`. Pour la version contrôlée, reprendre l’image déjà gardée dans l’artefact de la passe `preversion.yml`, et vérifier son empreinte ; la reconstruire seulement si l’artefact a expiré, et le dire dans la page.
3. **Page** : étiquette `recette-canevif-<sha7>`, titre « Canevif — recette <sha7> », préversion cochée, texte de `docs/operations/page-preversion.md`. Pour l’état non contrôlé, un autre texte et une autre fin de guide disent en premier ce qui n’a pas été vérifié, le résultat réel de la CI de ce commit et l’absence d’essai de retour. Jamais les résultats d’un autre commit.
4. **Garde-fous** : commit de la branche seulement ; scan de l’image ; arrêt sur toute faille haute ou critique autre que CVE-2026-146838, et sur celle-ci après le 21 janvier 2027 (EXC-02) ; arrêt si l’étiquette existe déjà, sans rien remplacer. Brouillon d’abord, public quand les quatre fichiers sont joints et leurs sommes revérifiées ; un échec ne laisse pas de page incomplète visible.
5. **Droits** : `contents: write` pour la seule tâche qui publie, séparée de celle qui construit ; actions épinglées par empreinte ; aucun secret ajouté. Relecture par `enterprise-security-reviewer`.
6. **Guide court** pour le propriétaire, avec le chemin exact à l’écran, dans `docs/operations/`. Mettre à jour la marche à suivre de la [fiche 04](04-preversion.md), qui finit désormais par « le propriétaire appuie ».

**Vérifier.** `actionlint`, essai du contrat des fichiers de CI (`tests/product/ci-workflow.test.mjs`), et chaque étape jouée ici avec un faux `gh` : étiquette déjà prise, artefact expiré, faille nouvelle, envoi coupé. Le premier vrai clic appartient au propriétaire : le dire.

**Résultat.** Livré le 23 décembre 2026. **Jamais actionné** : le premier vrai clic appartient au propriétaire. Gestes et adresse préremplie : [guide du bouton](../../../docs/operations/bouton-preversion.md).

`e45dd7c` a été mise en ligne par le compte du propriétaire à 8 h 28 UTC, pendant ce lot. Le bouton la refuse donc, étiquette déjà prise : « Dernière préversion contrôlée » servira à partir de la suivante.

| Contrôle | Résultat |
|---|---|
| Vraie préparation de `e45dd7c`, en lecture seule, étiquette existante masquée | Même image (`sha256:2f5a3275…`), même guide et mêmes composants du SBOM que la page en ligne ; les autres fichiers du ZIP sont identiques. Le SBOM porte sa date et son numéro de série, donc les sommes du ZIP et du SBOM changent |
| Sans masque, sur le vrai dépôt | Arrêt : l’étiquette existe déjà |
| Faux `gh` et faux `docker`, `tests/product/preversion-button.test.mjs` | 9 essais réussis : étiquette ou brouillon déjà pris, artefact expiré ou étranger, faille nouvelle, accord terminé, résultats d’un autre commit, envoi coupé, fichier abîmé, réponse perdue, préparation trop ancienne |
| `actionlint` 1.7.7 | Aucun signalement |
| Relecture `enterprise-security-reviewer` | Aucun défaut bloquant ; 4 importants, dont 3 corrigés et 1 en attente d’une décision, ci-dessous ; 3 mineurs corrigés sur 4 |

**Pas essayé** : l’exécution chez GitHub, l’envoi réel, la page préremplie à l’écran, la construction réelle de l’état non contrôlé.

**Reste ouvert.** Si GitHub crée le brouillon mais que sa réponse se perd, le brouillon reste, invisible du public, et bloque le clic suivant jusqu’à sa suppression à la main. Le guide le dit.

**À trancher par le propriétaire.** EXC-02 demande que chaque image couverte soit inscrite avec son empreinte. Une image reconstruite ou non contrôlée ne peut pas l’être avant le clic. La fiche autorise ces deux cas : la page affiche l’empreinte et « absente du registre des contrôles ». Autre option : refuser ces images tant que la faille est présente.

### Décisions prises en autonomie

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| L’étiquette est posée sur la branche par défaut ; la page donne le lien du code exact | Un jeton personnel en secret, ou finir la publication à la main | GitHub [interdit](https://docs.github.com/en/rest/releases/releases#create-a-release) au jeton d’Actions de viser un commit dont les flux diffèrent de la branche par défaut, ce qui est le cas de `e45dd7c`. La fiche exclut tout secret | Ajouter `target_commitish` dans `publier.mjs`, avec un jeton autorisé |
| Pour l’état non contrôlé, les phrases du guide qui racontent un essai sont retirées | Garder l’avertissement seul | Elles parlent d’un autre commit | `tried`, dans `preparer.mjs` |
