# Spécification fonctionnelle du quiz chronométré par manche

| Champ | Valeur |
|---|---|
| Branche | 004-quiz-chronometre |
| Création | 2026-12-03 |
| État | Brouillon pour la planification |
| Besoin | Donner le même temps de réponse aux participants d’une manche, y compris après reconnexion ou redémarrage. |

[Inventaire de parité Canevif](../../docs/interne/perimetre-fonctionnel.md) · [Classement existant](../002-classement-quiz-presentation/spec.md) · [Activités Engage](https://help.miro.com/hc/fr/articles/31128769674130-Activit%C3%A9s-Engage)

## User Scenarios & Testing

### Story 1 — Ouvrir et clore une manche (P1)

Un animateur autorisé choisit le temps de réponse au moment d’ouvrir le quiz du cadre courant. Il peut suivre le temps écoulé et décider quand fermer la manche et révéler la solution.

**Valeur** — L’animateur fixe le rythme de la présentation et garde la main sur le moment où le groupe voit les résultats.

**Test indépendant** — Ouvrir une manche de 15 secondes sur une présentation commune, constater l’arrêt de la collecte, puis clore la manche. Répéter en mode sans limite.

1. **Étant donné** un cadre éligible et une manche à ouvrir, **quand** l’animateur choisit **Chronométrée**, **alors** le formulaire propose 30 secondes et accepte une durée entière de 15 à 120 secondes incluses. Une valeur hors de cet intervalle ou fractionnaire laisse le cadre sans activité nouvelle (FR-001).
2. **Étant donné** un choix **Sans limite**, **quand** la manche s’ouvre, **alors** elle garde la collecte et la clôture manuelle habituelles. Une manche existante ouverte avant cette évolution garde aussi ce comportement (FR-001, FR-002).
3. **Étant donné** une ouverture confirmée dont l’animateur a perdu la confirmation, **quand** il renvoie la même demande pour cette manche, **alors** il retrouve l’ouverture et l’échéance d’origine. Une autre durée sous le même identifiant est refusée (FR-002, FR-006).
4. **Étant donné** une manche chronométrée, **quand** l’animateur la clôt avant l’échéance ou après l’arrêt de la collecte, **alors** les réponses confirmées alimentent l’agrégat habituel. Avant la clôture, le temps écoulé ne révèle ni la solution ni l’agrégat (FR-008, FR-009).

5. **Étant donné** une personne sans droit de modération ou une présentation dont le cadre a changé depuis sa demande, **quand** elle tente d’ouvrir une manche chronométrée, **alors** la demande est refusée et la manche courante garde son état (FR-002, FR-010).

### Story 2 — Répondre avant l’échéance commune (P1)

Un participant voit le temps restant, soumet sa réponse et peut la corriger tant que la collecte est ouverte. Un membre choisit séparément de rejoindre le classement avant sa première réponse et avant l’échéance.

**Valeur** — Un affichage identique de la règle et un refus prévisible des réponses tardives rendent le classement compréhensible pour le groupe.

**Test indépendant** — Avec trois membres et un invité admis, envoyer une réponse avant, à l’instant exact et après l’échéance. Vérifier la dernière réponse confirmée et l’absence de création ou de correction tardive.

1. **Étant donné** une manche ouverte, **quand** le service traite un bulletin valide avant l’échéance, **alors** il le confirme. Un premier bulletin ou une correction traités à l’échéance exacte ou plus tard sont refusés, même si la demande a été envoyée plus tôt (FR-003, FR-004).
2. **Étant donné** une réponse déjà confirmée, **quand** le même participant encore autorisé renvoie la demande exacte pour la même manche et la même réponse, **alors** l’accusé de réception peut être retrouvé sans nouveau bulletin ni changement de score. Une réponse différente envoyée après l’échéance ne remplace rien (FR-004, FR-006).
3. **Étant donné** un membre sans réponse ni inscription à ce classement, **quand** il accepte le classement avant l’échéance, **alors** il est inscrit une fois sous le pseudonyme du classement. À l’échéance et après, toute nouvelle inscription à cette manche est refusée. Une inscription déjà confirmée reste acquise (FR-005, FR-006).
4. **Étant donné** un invité déjà admis à l’activité selon la politique du tableau, **quand** il répond depuis sa page de participation, **alors** la même échéance s’applique. La participation par le cadre, le volet d’atelier ou la page dédiée suit la même limite. Les droits, le périmètre de l’invitation et le statut vis-à-vis du classement suivent les règles actuelles (FR-004, FR-010).
5. **Étant donné** un membre au clavier ou un participant sur une largeur de 360 pixels, **quand** la collecte commence puis expire, **alors** le temps restant et l’arrêt de la collecte sont perceptibles en texte. Le compte à rebours laisse le focus en place et l’expiration ne produit qu’une annonce d’état (FR-003, FR-011).

### Story 3 — Reprendre une présentation ou revenir à l’image précédente (P1)

Un membre reprend après coupure et retrouve l’état réellement enregistré de la manche. L’exploitation peut revenir à l’image précédente en préservant les réponses confirmées et l’arrêt des contributions tardives.

**Valeur** — Une panne, un changement de présentateur ou une intervention d’exploitation ne prolonge pas le temps de réponse et ne fausse pas les résultats.

**Test indépendant** — Couper l’accès à une manche de 30 secondes, redémarrer le service avant et après l’échéance, puis effectuer le chemin de retour et de reprise sur des données de recette. Comparer les réponses et le classement.

1. **Étant donné** une ouverture confirmée, **quand** le participant se reconnecte, recharge le tableau ou reprend la présentation après un redémarrage, **alors** il retrouve la même échéance et sa dernière réponse confirmée. Si l’échéance est passée, la collecte reste arrêtée (FR-002, FR-007).
2. **Étant donné** que l’accès du membre ou de l’invité a été retiré pendant la coupure, **quand** il revient, **alors** les règles courantes s’appliquent aux lectures, aux réponses et aux rejeux. Si la manche est supprimée ou rejetée lors de l’archivage, le rejeu de son ouverture ne la recrée pas (FR-006, FR-010).
3. **Étant donné** des manches ouvertes ou clôturées, des réponses confirmées et une manche chronométrée expirée, **quand** l’opérateur suit la procédure de retour à l’image précédente, **alors** cette version conserve les données confirmées et ne reprend aucune collecte tardive. La réinstallation de l’image récente retrouve les états et les scores consolidés (FR-012).
4. **Étant donné** une réponse correcte confirmée avant l’échéance, **quand** l’animateur clôt les manches puis publie le classement, **alors** la dernière réponse correcte vaut 1 000 points quelle que soit sa rapidité. Une dernière réponse incorrecte ou une manche manquée vaut zéro, et les ex æquo conservent le même rang (FR-008, FR-009).

### Edge Cases

- Une manche close par l’animateur arrête immédiatement la collecte, même si son temps n’est pas épuisé. Le rejeu d’une réponse confirmée reste soumis à l’identité, à l’activité cible et aux droits courants.
- Une correction encore locale, une requête dont le traitement commence après l’échéance et une horloge d’appareil avancée ou retardée ne modifient pas l’heure limite officielle.
- Plusieurs participants peuvent répondre pendant la dernière seconde. La règle de décision reste identique pour chacun. Lorsque le membre retrouve un bulletin plus récent que celui qu’il tente de corriger, le comportement de concurrence existant s’applique.
- Une arrivée tardive sur le cadre donne uniquement le temps qui reste. Une navigation vers un autre cadre ou un changement d’appareil ne remet pas le chronomètre à zéro.
- L’animateur peut clore une manche sans bulletin. La publication du classement conserve le traitement actuel des manches manquées et des ex æquo.

## Requirements

### Functional Requirements

- **FR-001** — Permettre à l’animateur autorisé de choisir **Sans limite** ou une durée entière de 15 à 120 secondes au moment d’ouvrir la manche du cadre courant. En mode chronométré, proposer 30 secondes.
- **FR-002** — Fixer une échéance commune à partir de l’ouverture confirmée. Conserver cette échéance pendant la manche. Une activité sans durée garde sa collecte manuelle.
- **FR-003** — Montrer le temps restant et l’arrêt des réponses aux participants autorisés. L’affichage suit le temps restant commun et peut se mettre à jour sur un appareil reconnecté.
- **FR-004** — Confirmer une première réponse ou une correction valide traitée strictement avant l’échéance. Après une clôture manuelle ou dès l’échéance, refuser toute nouvelle écriture de réponse et conserver la dernière version confirmée.
- **FR-005** — Laisser un membre s’inscrire volontairement au classement avant sa première réponse confirmée et avant l’échéance. Interdire une nouvelle inscription à la manche à partir de l’échéance.
- **FR-006** — Garantir qu’un rejeu exact d’ouverture, de réponse ou d’inscription déjà confirmée ne crée aucune seconde manche, réponse ou inscription et ne repousse aucune échéance. Une ouverture réémise sous le même identifiant avec une autre durée est un conflit. Appliquer les validations d’accès et d’identité courantes au rejeu.
- **FR-007** — Retrouver l’échéance d’origine et la dernière réponse confirmée après navigation, reconnexion ou redémarrage. Protéger les mêmes états lorsque le redémarrage intervient pendant ou après la collecte.
- **FR-008** — Laisser le modérateur clore une manche avant ou après l’échéance. La clôture explicite rend les résultats de cette manche disponibles selon les droits actuels. La publication du classement intervient depuis le cadre final selon ses règles existantes.
- **FR-009** — Garder confidentiels la solution, les bulletins d’autres personnes et l’agrégat jusqu’à la clôture, puis garder le classement privé jusqu’à sa publication. Conserver le barème fixe de 1 000 points et les rangs partagés pour les ex æquo.
- **FR-010** — Appliquer les contrôles d’accès, de session, d’organisation et d’invitation déjà prévus. Une révocation arrête lecture et écriture. Un invité admis peut répondre à l’activité dans sa portée actuelle, avec la même échéance.
- **FR-011** — Rendre le réglage de la durée, la réponse et la clôture utilisables au clavier et sur une largeur de 360 pixels. Fournir l’état en texte, sans déplacement automatique du focus à l’expiration.
- **FR-012** — Lors du retour à l’image précédente et de la reprise, préserver les données d’activité confirmées, la clôture des manches et les résultats publiés. Empêcher la collecte tardive ou la réouverture d’une manche chronométrée pendant cette procédure.

### Key Entities

- **Manche de quiz** — Une question liée au cadre courant d’une présentation commune. Elle possède un mode de collecte, une heure d’ouverture, une échéance éventuelle et un état de clôture.
- **Réponse confirmée** — Dernière réponse acceptée pour un participant et cette manche. Une réponse refusée ne change pas la réponse confirmée.
- **Inscription au classement** — Consentement d’un membre avant sa première réponse, associé au classement courant et à son pseudonyme.
- **Clôture et classement** — La clôture autorise la lecture de l’agrégat de la manche. La publication autorise la lecture du classement final.

## Success Criteria

### Measurable Outcomes

- **SC-001** — Les essais acceptent 15, 30 et 120 secondes et le mode **Sans limite**. Ils refusent 14 secondes, 121 secondes et une durée fractionnaire sans créer d’activité.
- **SC-002** — La recette à horloge contrôlée confirme une réponse traitée une milliseconde avant l’échéance. Elle refuse chaque réponse nouvelle et correction à l’instant exact et une milliseconde après, pour un membre et un invité admis. La réponse confirmée garde sa version.
- **SC-003** — Tous les scénarios de reconnexion et de redémarrage retrouvent l’échéance initiale. Un rejeu d’ouverture, de réponse ou d’inscription confirmée n’ajoute aucun effet et une révocation ferme l’accès.
- **SC-004** — Les parcours de qualification dans les trois moteurs de navigateur démontrent le réglage, la réponse, l’arrêt perceptible de la collecte et la clôture au clavier ainsi que sur une largeur de 360 pixels. L’expiration est annoncée une seule fois tant que le panneau reste ouvert.
- **SC-005** — Les témoins participants ne voient aucune solution, aucun agrégat ni aucun score avant les actions de publication prévues. Après clôture et publication, une réponse correcte vaut 1 000 points sur chaque manche.
- **SC-006** — Le retour et la reprise sur un jeu de données synthétique conservent tous les bulletins confirmés et tous les résultats publiés. La version utilisée pendant le retour ne permet aucune réponse tardive aux manches concernées.

## Assumptions

- Une manche nouvellement ouverte reste sans durée tant que l’animateur n’active pas le chronomètre. L’activation propose 30 secondes. L’heure de traitement du service fait foi pour toutes les réponses.
- L’échéance arrête la collecte. La clôture et la publication restent les gestes explicites correspondant à deux niveaux de visibilité différents.
- Ce lot s’appuie sur la présentation commune, les activités, les droits et le classement membre déjà spécifiés. Il conserve les réponses ordinaires des invités autorisés.
- Le barème fixe de cet incrément reste en vigueur avec ou sans durée. Le choix du barème de vitesse fait l’objet d’un lot distinct. Les classements multi-manches pour invités restent dans le périmètre global. [Barème de vitesse](../010-quiz-vitesse/spec.md) · [Inventaire](../../docs/interne/perimetre-fonctionnel.md)
- La procédure de retour est éprouvée avec des données synthétiques avant toute utilisation en exploitation.
