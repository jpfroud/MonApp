# Plan technique de la manche de quiz chronométrée

| Champ | Valeur |
|---|---|
| Branche | 004-quiz-chronometre |
| Base | 2e3aeff, candidat q1008b |
| Date | 2026-12-03 |
| Exigences | [Spécification](spec.md) |
| Phase | Planification |

## Summary

L’animateur peut ouvrir une manche sans limite ou de 15 à 120 secondes. La durée est rattachée à l’ouverture durable de cette manche. L’échéance arrête les réponses et inscriptions nouvelles dans la transaction existante. La clôture explicite et le calcul des 1 000 points conservent leurs effets. Le contrôle dans le schéma s’applique aussi à une image précédente sur le volume déjà migré.

## Technical Context

| Élément | Choix |
|---|---|
| Langage et dépendances | Node 24, TypeScript, React et SQLite WAL existants, sans nouvelle dépendance. |
| Données | Ajout nullable et idempotent à la manche. Garde des écritures des deux tables de bulletins et de la table d’inscriptions. |
| Interface | Ouverture dans le panneau de présentation. Compte à rebours pendant la collecte dans le formulaire partagé. |
| Plateformes | Conteneur Linux et poste de recette Windows. Tests ciblés sur Chromium, Firefox et WebKit. |
| Budget de charge | Requête indexée sur le couple tableau et activité. Rafraîchissement local du texte et intervalle de lecture existant. Comparaison des seuils du banc actif. |
| Contraintes | Traitement en file, un écrivain SQLite, droits et portée revérifiés dans le savepoint, données de recette synthétiques. |

## Constitution Check

| Principe | Disposition de conception et preuve attendue |
|---|---|
| Produit vérifiable | Les FR-001 à FR-012 et les six mesures de la spec tracent chaque phase. L’échec initial et le passage après implémentation sont conservés. |
| Simplicité et réversibilité | Une durée par manche, un chemin de réponse existant, un volume compatible et les deux retours de version en recette. |
| Confidentialité | Réutilisation des contrôles de session, du compte épinglé, des droits du tableau et du SSO. Aucune nouvelle exposition des résultats, scène ou trame. |
| Tests et CI | Test d’intégration de l’instant exact, lot navigateur avec HTTPS et essai de l’image précédente avec copie synthétique. |
| Exploitation et chaîne de production | Artefacts identifiés et preuve de garde au retour, intégrité SQLite, mesures de lecture et d’écriture sous charge. |
| Traçabilité | Le plan, le contrat et le guide relient faits, décisions et tests. La revue et les résultats exécutés sont consignés séparément. |

La conception conserve les frontières actuelles. La décision D-006 consigne déjà le fonctionnement consultatif de GStack sur Codex. L’état de ratification de la constitution et les portes de revue et de livraison restent ceux du projet. [Décisions du projet](../../docs/project/decisions.md) · [Constitution](../../.specify/memory/constitution.md)

## Project Structure

| Zone | Points d’entrée et responsabilité |
|---|---|
| Recherche et conception | [Recherche](research.md), [modèle de données](data-model.md), [contrat](contracts/quiz-chronometer.md) et [guide de recette](quickstart.md). |
| Classement | [presentation-quiz.mjs](../../server/presentation-quiz.mjs) valide la commande, le contexte du cadre et le rattachement, ainsi que l’inscription. Préserver la publication existante. |
| Activités | [activities.mjs](../../server/activities.mjs) projette l’état et partage la garde entre bulletins membre et invité. |
| Schéma et file | [store.mjs](../../server/store.mjs) installe le schéma avant de préparer les accès. La file et ses savepoints restent communs. Un module de durée partagé peut isoler les instructions SQLite et la recherche d’échéance sans cycle d’import entre quiz et activités. |
| Transport | [index.mjs](../../server/index.mjs) conserve les routes et leurs contrôles. Le réglage de l’horloge de recette doit rester interne au processus. |
| Formulaires | [Activities.tsx](../../src/Activities.tsx) gère la saisie et le compte à rebours dans les surfaces existantes. [PresentationQuiz.tsx](../../src/PresentationQuiz.tsx) transmet la durée à l’ouverture du cadre et arrête l’inscription en même temps que les réponses. |
| Recette | [Quiz produit](../../tests/product/presentation-quiz.test.mjs), [audience](../../tests/product/activity-audience-runtime.test.mjs), [file](../../tests/product/activity-write-queue.test.mjs), [quiz navigateur](../../tests/browser/presentation-quiz.spec.mjs) et [HTTPS](../../tests/browser/activity-audience-tls.spec.mjs). |

## Ordre de réalisation

1. Écrire et exécuter le [scénario rouge d’acceptation](quickstart.md#premier-essai-à-écrire-et-exécuter). Borner l’ouverture et le premier puis le dernier instant recevables avec une horloge de recette.
2. Faire passer ouverture, rejeu, expiration et inscription dans la même transaction d’activité. Comparer les droits courants et la révision, distinguer rejeu exact de la dernière écriture et nouvelle mutation, conserver le reçu de l’activité archivée. Vérifier la clé d’ouverture dans le formulaire quand seule la durée change.
3. Installer la protection SQLite interversion à partir d’une migration additive. Exercer insertion et mise à jour des deux formes de bulletin et insertion d’une inscription de manche expirée. Les fonctions de garde sont disponibles sur les images de secours sans module chargé. L’échec rejette uniquement le savepoint touché.
4. Rendre le réglage de durée et l’état expiré accessibles au clavier, en présentation et sur les autres surfaces de réponse. Ancrer l’affichage sur la mesure serveur puis sur une horloge monotone. Conserver l’action de clôture et une annonce unique. Vérifier la réactivation de l’onglet et la reconnexion.
5. Exécuter les essais de reprise, confidentialité, montée et retour d’image. Vérifier les cinq gardes natives et le schéma après redémarrage effectif des images q1008b et T273. Conserver le registre des contrôles, puis rejouer les parcours de navigateur et la charge du lot avant qualification.

## Complexity Tracking

La protection du volume déjà migré couvre le cas où le serveur récent ne démarre plus. L’absence de ce serveur est la raison de conserver la garde SQLite au-delà du contrôle applicatif. Les garde-fous utilisent les index existants et évitent une nouvelle file ou un service de planification.

## État de la revue technique

Le préambule gstack-plan-eng-review a ouvert une session interactive pour ce plan. Le sélecteur de structure et le registre d’arbitrages n’ont pas été exécutés. La directive d’autonomie permet de poursuivre le brouillon de plan sans enregistrement d’une revue approuvée. La contre-lecture indépendante des sources q1008b et T273 confirme les écritures anciennes et le besoin d’un contrôle disponible quand le processus récent est arrêté. Les résultats d’exécution restent à produire.
