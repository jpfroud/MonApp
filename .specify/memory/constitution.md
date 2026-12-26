<!--
Rapport de synchronisation
Version 1.0.0 → 2.0.0. Le niveau majeur reflète le passage d’exigences conditionnelles à des exigences obligatoires.
Principes révisés : sécurité, tests et CI, chaîne de production, exploitation, décisions humaines et traçabilité.
Sections révisées : contraintes du profil Entreprise et cycle de réalisation.
Sections retirées : aucune.
À confirmer : date de ratification par le responsable.
-->

# Canevif Constitution

## Core Principles

### I. Produit vérifiable

Chaque fonctionnalité significative doit avoir des critères d’acceptation approuvés, des
règles métier explicites et des tests reliés à ces critères. Les spécifications versionnées
font foi et le responsable métier valide les arbitrages.

### II. Simplicité et réversibilité

Le projet doit utiliser une architecture proportionnée avec des composants maintenus et des
contrats explicites. Les choix coûteux à inverser exigent une décision d’architecture validée.

### III. Sécurité et confidentialité dès la conception

Les accès doivent respecter le moindre privilège avec des contrôles côté serveur et par objet.
Le projet doit séparer ses environnements et ses données, protéger les secrets et définir les
règles de conservation et de suppression. Un modèle de menaces doit couvrir le périmètre du
produit. Pour le web, la cible initiale est OWASP ASVS niveau 2, ajustée au modèle de menaces.
Les données réelles restent dans les systèmes approuvés.

### IV. Tests et intégration continue

Chaque PR doit exécuter les contrôles applicables, y compris les PR automatisées. Les tests
unitaires, d’intégration et de bout en bout doivent couvrir les parcours critiques, les erreurs,
les droits, l’intégrité, les invariants et la concurrence selon le périmètre. Des contrôles
automatisés doivent vérifier les frontières d’architecture. Les contrôles requis doivent bloquer
une livraison en cas d’échec, conformément au contrat CI/CD Entreprise.

### V. Chaîne de production maîtrisée

Les builds doivent utiliser des versions maintenues et des fichiers de verrouillage. La chaîne
doit inclure des analyses de dépendances, de code et de secrets, ainsi qu’un inventaire logiciel
(SBOM), des preuves de provenance et un contrôle des images lorsqu’elles sont utilisées. La CI
applique le moindre privilège. Chaque artefact a un identifiant immuable et la version déployée
est contrôlée périodiquement. Les changements sensibles et la promotion en production exigent
une validation humaine.

### VI. Exploitation et maintenance

Le service doit avoir un responsable, des objectifs de service et de reprise (SLO, RTO et RPO),
des journaux sans données sensibles, des alertes et une procédure de retour arrière. Les
données persistées nécessitent des sauvegardes et une restauration testée. Les opérations
sensibles doivent être auditables et les migrations vérifiées. La maintenance doit suivre les
vulnérabilités de l’artefact réellement déployé. La clôture d’un correctif exige que l’instance
concernée ait été mise à jour et vérifiée.

### VII. Décisions humaines

Le responsable doit approuver les risques résiduels, les choix structurants, les traitements
de données sensibles, les opérations irréversibles et la mise en production.
Avant tout développement métier dans Codex, il doit accepter explicitement le fonctionnement
consultatif de GStack. La CI, le sandbox et les droits du dépôt distant restent des protections
distinctes.

### VIII. Preuves et suivi versionnés

Les spécifications, décisions, plans et preuves de validation doivent évoluer avec le projet.
Les comptes rendus indiquent les contrôles configurés, ceux exécutés et ceux effectivement
bloquants. Spec Kit maintient les spécifications. GStack est obligatoire pour les revues et la QA
selon le flux du dépôt.

## Contraintes du profil Entreprise

La constitution d’ingénierie, le contrat CI/CD, la politique de sécurité et les checklists
Entreprise s’appliquent. Le projet doit tenir le registre des contrôles avec leur périmètre,
leurs preuves et les exceptions approuvées. Une préproduction et une procédure de retour
arrière sont requises avant la mise en production. Les analyses dynamiques s’exécutent dans
un environnement autorisé selon la surface exposée. Les tests de performance et d’accessibilité
suivent les objectifs et usages du produit.

## Cycle de réalisation et validation

Le cadrage commence par le besoin, les utilisateurs et le premier parcours de bout en bout.
Le responsable valide ce parcours et ses critères d’acceptation avant l’implémentation. Les
changements significatifs suivent le cycle Spec Kit complet avec traçabilité des exigences,
une revue indépendante et une QA adaptée. Les changements sensibles passent aussi par une
revue de sécurité dédiée. La CI applicative est mise en place après le choix de la stack.

## Governance

Les règles de référence figurent dans `docs/engineering/constitution.md` et
`docs/engineering/active-profile.md`. Toute modification normative doit être documentée,
revue et approuvée par le responsable. Utiliser une version majeure pour une rupture de
gouvernance, mineure pour un ajout et corrective pour une clarification. Chaque revue vérifie
la conformité aux principes applicables. Une exception approuvée doit préciser son périmètre,
sa durée et son contrôle compensatoire.

**Version**: 2.0.0 | **Ratified**: TODO(RATIFICATION_DATE) | **Last Amended**: 2026-11-29
