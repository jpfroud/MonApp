# Spécification — Barème de vitesse des quiz de présentation

**Branche** `codex/quiz-vitesse`

**Date** 2026-12-03

**État** Proposition pour revue indépendante

**Base** `9df7bff`

Le classement d’une présentation compte aujourd’hui 1 000 points par bonne réponse. L’animateur peut rendre la vitesse déterminante sur une manche chronométrée. Pour ce mode, la référence décrit une plage de 500 à 1 000 points par bonne réponse. En mode fixe, une bonne réponse reste à 1 000 points. [Activités Engage, FAQ sur le barème](https://help.miro.com/hc/en-us/articles/31128769674130-Engage-activities)

## Scénarios et critères d’acceptation

### US1 — Choisir le mode de la manche (P1)

Le propriétaire ou un éditeur dans un contexte de présentation autorisé choisit le barème avant d’ouvrir une manche. Les membres voient le barème annoncé avant de répondre, en présentation et dans le panneau Activités.

1. **Étant donné** un cadre éligible sous le contrôle de l’animateur, **quand** il ouvre le formulaire au clavier et choisit une durée, **alors** il peut activer **Bonus de vitesse**. Une nouvelle ouverture propose le barème fixe comme valeur initiale. La commande décrit la plage de points et l’application prend en compte le choix à l’ouverture confirmée.
2. **Étant donné** une manche sans limite, **quand** l’animateur revient à ce mode ou qu’une demande tente d’activer le bonus sans durée, **alors** la manche ouverte utilise le barème fixe ou la demande invalide est refusée avant création.
3. **Étant donné** une ouverture confirmée dont la réponse s’est perdue, **quand** l’animateur rejoue exactement la commande dans le contexte autorisé, **alors** il retrouve la même manche et la même échéance. Une demande qui change la durée, le barème ou le contexte de la manche est refusée.

### US2 — Recevoir le score de la réponse confirmée (P1)

Deux membres inscrits répondent juste à des instants distincts pendant une manche à bonus et retrouvent des scores conformes aux temps d’acceptation par Canevif.

1. **Étant donné** une manche de 30 secondes, **quand** une bonne réponse est acceptée à l’ouverture, après 15 secondes ou à 29 999 ms, **alors** elle vaut respectivement 1 000, 750 ou 500 points. Une réponse fausse vaut 0. Une bonne réponse en mode fixe vaut 1 000 quel que soit l’instant autorisé.
2. **Étant donné** une réponse déjà confirmée, **quand** le membre la corrige à temps, **alors** la dernière version confirmée décide de l’exactitude et du nombre de points. Un envoi exact rejoué conserve les points calculés pour la version déjà confirmée. Deux corrections concurrentes fondées sur la même version autorisent au plus une nouvelle version.
3. **Étant donné** que l’échéance est atteinte ou que l’animateur clôt la manche, **quand** une nouvelle réponse ou correction est proposée, **alors** elle est refusée par les règles actuelles. La clôture anticipée garde la durée prévue pour évaluer les réponses déjà confirmées.

### US3 — Publier et retrouver le classement (P1)

L’animateur publie la somme des manches au cadre final après clôture. Les participants volontaires consultent leur score sous pseudonyme après rechargement et reprise du service.

1. **Étant donné** deux manches closes, une à bonus et une au barème fixe, **quand** l’animateur publie, **alors** les scores s’additionnent, les égalités gardent le même rang et les membres retrouvent le même résultat après rechargement.
2. **Étant donné** une manche en collecte ou une publication interrompue, **quand** un participant consulte le classement ou que ses droits changent, **alors** il ne reçoit aucun score en préparation. Le classement publié montre les pseudonymes, rangs et points. Canevif utilise l’heure serveur au moment du calcul et garde seulement les points utiles à la publication. Le barème peut donner une approximation du temps à partir d’un score publié.
3. **Étant donné** un membre qui répond sans inscription ou un invité HTTPS autorisé, **quand** il soumet une réponse, **alors** sa participation reste comptée dans l’activité selon les règles actuelles et son bulletin ne l’inscrit pas au classement.
4. **Étant donné** un classement de l’ancien paquet créé avant l’arrivée du bonus, **quand** il est relu, continué ou publié, **alors** il garde le barème fixe sans reconstituer des temps passés. Un paquet antérieur peut relire les résultats déjà publiés. Il ne valide pas au barème fixe une publication encore en préparation qui comprend une manche à bonus.

### Cas limites

- Le temps utile est le temps de décision de Canevif sur la modification confirmée. Les horloges et délais affichés sur les appareils ne modifient pas les points.
- Changer de cadre ou reconnecter une page garde l’ouverture, la durée et le barème confirmés. L’échéance conserve la distinction existante entre arrêt de la collecte et clôture.
- Une réponse absente apporte 0 point. Les règles actuelles de présence au classement et de rang restent applicables.
- Si les points calculés pour la version confirmée manquent dans une nouvelle manche à bonus, le classement reste en préparation, même si ce bulletin est faux ou le seul bulletin classable. L’animateur reçoit un refus explicite et une indication de reprise. Un classement légitimement vide reste publiable.

## Exigences

### Exigences fonctionnelles

- **FR-001** — Proposer, dans le formulaire accessible d’ouverture d’une manche chronométrée, une option de vitesse désactivée initialement. Annoncer le mode confirmé et la plage de points aux participants.
- **FR-002** — Enregistrer ce mode avec la manche, sa durée, l’activité et la génération du cadre. Contrôler les droits de l’animateur, la validité du contexte et la cohérence du rejeu.
- **FR-003** — Pour une bonne réponse dans une manche à bonus, attribuer `500 + floor(500 × R / D)`, où `D` est la durée configurée et `R` le temps restant à l’acceptation par Canevif, borné de 0 à `D`, dans la même unité. Conserver 1 000 points en mode fixe et 0 pour une mauvaise réponse.
- **FR-004** — Calculer les points du barème de vitesse dans l’écriture qui accepte un bulletin éligible. Conserver les points calculés avec la version, sans stocker l’heure individuelle. La correction acceptée remplace ces valeurs. Un rejeu exact ou une demande refusée garde la version et ses points.
- **FR-005** — Conserver les conditions d’échéance, de clôture et de prise en compte des inscriptions volontaires. Figer les scores au cadre final après fermeture des manches.
- **FR-006** — Protéger les résultats partiels, les points par bulletin et les identités de compte. Appliquer les droits actuels de présentation, de tableau et de session aux lectures, écritures et reprises. Retirer les points par bulletin après publication ou abandon dans le nettoyage existant.
- **FR-007** — Donner aux anciennes manches et aux nouvelles manches sans activation le barème fixe. Conserver les résultats déjà publiés et bloquer la publication d’un classement bonus par un paquet qui ignore sa règle.
- **FR-008** — Garantir le même agrégat selon le chemin de publication, y compris après interruption ou reprise. Signaler une donnée requise manquante sans exposer de classement partiel.
- **FR-009** — Maintenir le parcours invité et le parcours de réponse membre sans inscription au classement.

### Entités clés

- **Manche de classement** avec cadre et génération, durée, activité et mode de score confirmé.
- **Bulletin confirmé d’un membre inscrit** avec valeur, version et points calculés à l’acceptation pour les manches à bonus.
- **Classement publié** avec somme des scores, rang, pseudonyme et règle de publication retenue.
- **Tentative de publication** liée au classement, à la présentation courante et à l’ensemble de manches clôturées.

## Critères de réussite

- **SC-001** — Deux modes vérifiés au clavier, une activation sans durée refusée et aucune ouverture dupliquée après un rejeu identique.
- **SC-002** — Les trois exemples à 1 000, 750 et 500 points concordent avec la formule. Une réponse fausse et une bonne réponse fixe donnent respectivement 0 et 1 000. L’échéance refuse une nouvelle écriture à la milliseconde exacte.
- **SC-003** — Une seule correction concurrente est confirmée. Une version déjà confirmée garde son score au rejeu ainsi qu’après reprise. Tester séparément la perte de preuve SSO de l’hôte et celle de l’éditeur qui publie.
- **SC-004** — Les deux parcours de publication donnent les mêmes scores, rangs et égalités. Une publication incomplète ou avec donnée manquante n’expose aucun rang intermédiaire.
- **SC-005** — Le classement publié garde exactement trois champs par score, rang, pseudonyme et points. Les réponses d’un invité et d’un membre non inscrit continuent à compter dans l’activité.
- **SC-006** — Un aller-retour sur une copie d’un même état vérifie le barème fixe historique, la lecture intacte des résultats publiés, le refus par l’ancien paquet de publier les manches bonus et leur reprise correcte par le nouveau.
- **SC-007** — Les parcours de présentation et de réponse conservent leurs limites existantes de vingt manches et 2 000 répondants par activité.

## Hypothèses et périmètre

La présentation commune, la clôture des activités et l’inscription volontaire existent déjà. Ce lot couvre le score des membres inscrits. La spécification du classement multi-manches invité reprend ce barème dans une publication propre à l’invitation. La pause d’une manche reste un sujet distinct. [Classement membre](../002-classement-quiz-presentation/spec.md) · [Chronométrage](../004-quiz-chronometre/spec.md) · [Classement invité](../008-classement-quiz-invite/spec.md)
