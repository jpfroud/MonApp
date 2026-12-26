# ADR-0006 — Une administration pour toute l’installation

Statut : proposé, appliqué sur la branche `codex/canevif-suite-v3`, éteint par défaut, à valider par le propriétaire
Date : 2026-12-23 ; auteur : agent de développement ; validateur : à compléter

## Contexte et contraintes

Aucun rôle ne dépassait un espace ([ADR-0005](0005-administrateurs-espace.md)). Ouvrir un lien visiteur demandait des réglages dispersés, et suspendre un compte sans annuaire était impossible. Les images publiées comparent le schéma exact en mode roulant.

## Options et compromis

- **Variable d’environnement qui liste des adresses** : simple, mais ni journal, ni réglages, ni suspension, et un redémarrage par changement.
- **Rôle au-dessus de tous les espaces** : ouvrirait les tableaux de tous. Refusé.
- **Contrat facultatif à part, rôle sans accès au contenu** : retenu.

## Décision

1. Seule l’exploitation désigne, par une commande sur le serveur. Aucune route ne donne le rôle.
2. Le rôle ne lit que des nombres sur les tableaux. Il ne peut ni se confier un espace, ni ouvrir ce qu’un propriétaire ferme.
3. La règle des visiteurs est un maximum ajouté aux conditions existantes, relu à chaque usage d’un lien.
4. Des déclencheurs tiennent les suspensions, le mode et la durée des liens sous une image antérieure.
5. Le contrat s’installe par une option séparée, `--application`. Incomplet, il refuse le démarrage ; `--repair` le remet en état.

## Conséquences

Quatre tables et cinq déclencheurs, à reprendre par la migration du lot 44. Mode d’emploi et retour : [administration générale](../operations/administration-generale.md). Risques : TM-079.
