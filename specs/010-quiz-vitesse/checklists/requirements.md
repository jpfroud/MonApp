# Checklist de revue — Barème de vitesse des quiz de présentation

**Objet** Vérifier la qualité, la compatibilité et la confidentialité des exigences avant autorisation d’implémenter.

**Date** 2026-12-03

**Spécification** [Barème de vitesse](../spec.md)

**Plan** [Plan d’implémentation](../plan.md)

La revue indépendante du 3 décembre a vérifié le contrat et relevé des modifications de projection, de calcul, de confidentialité, de compatibilité et de recette. Les lignes cochées concernent le plan révisé. Les preuves de l’implémentation restent suivies dans les tâches.

## Parcours et barème

- [x] CHK001 Le choix au clavier, sa valeur par défaut, le mode sans limite et la confirmation de la durée sont-ils définis sans ambiguïté ? [FR-001–FR-002]
- [x] CHK002 La plage 500–1 000, le 0 d’une mauvaise réponse, les exemples, l’arrondi, la durée de référence et le barème historique sont-ils compatibles ? [FR-003, SC-002]
- [x] CHK003 La distinction entre fin de collecte, clôture, publication et changement de cadre est-elle couverte ? [FR-005, US2–US3]

## Réponses, droits et intégrité

- [x] CHK004 Le calcul des points au moment de la décision et la version du dernier bulletin accepté sont-ils testables pour la concurrence, le rejeu, la clôture et la reprise ? [FR-004, SC-003]
- [x] CHK005 Les conditions de génération, de rôle, d’identité, de session, d’inscription volontaire et de preuve SSO s’appliquent-elles à chaque étape prévue ? [FR-002, FR-005–FR-006]
- [x] CHK006 Le plan distingue-t-il une valeur manquante d’un vrai classement vide, et décrit-il l’interruption ainsi que la publication simultanée ? [FR-008, SC-004]
- [x] CHK007 Les réponses invitées et membres non inscrits conservent-elles leur parcours, et les champs secrets, y compris les temps individuels, restent-ils confinés ? [FR-006, FR-009, SC-005]

## Compatibilité et preuves

- [x] CHK008 Le plan propose-t-il une migration additive et reproductible avec barème fixe pour les anciennes manches, absence de reconstitution de leur âge et conservation des résultats publiés ? [FR-007, SC-006]
- [x] CHK009 L’ancien paquet peut-il suivre les parcours historiques et reprendre une réponse autorisée sans exposer un classement bonus calculé avec l’ancienne règle, dans les chemins synchrone et worker ? [FR-007, SC-006]
- [x] CHK010 La reprise traite-t-elle les scores préparés par une tentative ancienne et protège-t-elle le nouvel agrégat jusqu’à son commit ? [FR-008, SC-004, SC-006]
- [x] CHK011 Les tests déterministes et le parcours de bout en bout reçoivent-ils le bon niveau d’indépendance, de reproductibilité et de traçabilité ? [SC-001–SC-007]
- [x] CHK012 Le changement respecte-t-il les limites de l’agrégat et le budget de publication existants, avec un protocole comparatif identifiable ? [SC-007]
