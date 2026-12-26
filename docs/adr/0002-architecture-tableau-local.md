# ADR-0002 — Rendu et stockage du tableau local

Décision appliquée le 2026-11-29 pour la première version de Canevif. La réalisation est effectuée en autonomie conformément à la directive de l’utilisateur.

> **Remplacée pour le stockage** par l’[ADR 0007](0007-postgresql-et-plusieurs-pods.md) : Canevif n’emploie plus que PostgreSQL. Le rendu Canvas 2D et la synchronisation WebSocket restent.

## Choix

Utiliser React, Canvas 2D et une synchronisation WebSocket ordonnée côté serveur avec Node.js 24 et SQLite WAL. Garder le déploiement local mono-instance pendant la vérification. La première implémentation utilise un modèle d’objets indépendant du moteur graphique.

## Compromis

Canvas 2D permet de dessiner des primitives et du texte avec le runtime du navigateur. La navigation sur une scène dense exige des niveaux de détail, un élagage hors champ et des caches. WebGL reste une option pour les scénarios qui dépassent ces optimisations. SQLite réduit la configuration locale et permet de vérifier la persistance et la restauration. Une application multi-instance ou multi-région demande une décision distincte sur les sessions et le stockage.

## Vérification

Les critères portent sur le rendu navigateur, la permission cliente et serveur, la convergence sous charge et la récupération d’une base. Les preuves et les seuils ouverts sont conservés avec le résultat. Les tests de la version locale guident tout changement ultérieur du moteur ou du stockage.

[Architecture](../architecture/overview.md) · [Vérification](../interne/journal-des-essais.md)
