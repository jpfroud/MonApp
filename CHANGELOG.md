# Nouveautés

Ce qui change pour qui utilise ou exploite Canevif. Les versions suivent la [numérotation sémantique](https://semver.org/lang/fr/).

## 1.0.0 · 26 décembre 2026

Première version numérotée.

### Utiliser

- Un tableau sans bord : post-it, texte, formes, flèches, dessin, images, icônes, zones, tableaux, cartes mentales et 28 modèles.
- À plusieurs : curseurs et frappe en direct, suivi d’une personne, commentaires, mentions et réactions.
- Ateliers : minuteur, votes, mode privé, sondages et quiz, présentation commune.
- Partage par personne, par lien, ou avec des visiteurs sans compte.
- Imports PDF, Excel, CSV, Word, PowerPoint, Visio, Draw.io et Mermaid. Exports PNG, PDF, SVG, PowerPoint, CSV et JSON.
- Interface en français et en anglais, utilisable au clavier et sur téléphone.

### Exploiter

- **Une seule ligne à coller sous Windows**, pour installer ou mettre à jour, avec Docker ou Kubernetes. Sinon, Docker Compose, ou Kustomize sur Kubernetes et OpenShift.
- **`-MettreAJour` suit les versions numérotées**, publiées et contrôlées. Celui d’une version d’avant ne voit pas la 1.0.0 : prendre la ligne à coller.
- PostgreSQL 16.16 est la seule base. Un ou plusieurs pods.
- **Un processeur x86-64-v3, avec AVX2, est nécessaire** : les scripts Windows le vérifient avant d’arrêter la version en place. [Le vérifier ailleurs](docs/operations/postgresql.md#processeur-nécessaire).
- Node.js 24.24.0.
- Une mise à jour retire seule les restes de l’ancien nom. `-EffacerAncienNom` efface aussi, sur demande, les anciens volumes.
- Arrêt mesuré pour la mise à jour de PostgreSQL : environ 15 secondes avec Docker, 25 à un pod, 7 à 8 à plusieurs pods.
- Connexion d’entreprise OpenID Connect, annuaire SCIM, journal d’audit, administration générale.
- IA compatible OpenAI, absente tant qu’elle n’est pas réglée.

### Licence

- Canevif est placé dans le domaine public, par The Unlicense.

Ce qui n’a pas été essayé est dans les [limites connues](README.md#limites-connues-et-environnements-vérifiés). Les versions d’essai d’avant la 1.0.0 restent sur la [page des versions](https://github.com/jpfroud/MonApp/releases).
