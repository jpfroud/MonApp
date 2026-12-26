# ADR-0001 — Adoption du profil Entreprise

Le changement de profil a été accepté à la demande de l’utilisateur le 2026-11-29.

## Contexte et contraintes

Canevif a été généré avec le profil Production pour Codex. Le projet est au stade du cadrage.
Le starter enregistre un changement de profil dans un ADR et applique les règles du profil actif.

## Options et compromis

- Production applique les formalités Entreprise lorsque le risque le justifie.
- Entreprise impose dès le cadrage le cycle de spécification et de traçabilité complet, le
  registre des contrôles, les objectifs de service et de reprise et une revue de sécurité dédiée
  aux changements sensibles. Ces exigences ajoutent du travail de validation et d’exploitation.

## Décision et raisons

Adopter Entreprise pour Canevif à la demande de l’utilisateur. Le profil actif est enregistré
dans `starter.project.json` et la constitution Spec Kit reprend les exigences correspondantes.

## Conséquences, risques et mesures compensatoires

Le routage GStack dans Codex sous Windows natif reste consultatif. Le cadrage peut avancer.
Avant le développement métier, le responsable doit accepter explicitement cette limite.
La CI, le sandbox et les droits du dépôt distant devront être vérifiés séparément.

## Validation et retour arrière

Le contrôle de structure vérifie la cohérence entre la configuration et le profil actif.
Un retour à Production exige une décision approuvée et l’alignement de la constitution et du
profil sur cette décision. Les protections exigées par le risque continuent de s’appliquer.

[Profils du starter](../engineering/profiles.md) · [Intégration Codex](../engineering/codex.md)
