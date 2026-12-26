<div align="center">

<img src="public/icons/canevif-192.png" width="72" alt="">

# Canevif

**Le tableau blanc collaboratif que votre équipe héberge elle-même.**

[![Contrôles](https://github.com/jpfroud/MonApp/actions/workflows/product.yml/badge.svg?branch=codex/canevif-suite-v3)](https://github.com/jpfroud/MonApp/actions/workflows/product.yml)
[![Licence : Unlicense](https://img.shields.io/badge/licence-Unlicense-blue)](LICENSE)

[Essayer](#essayer) · [Guide d’utilisation](docs/utilisation.md) · [Documentation](docs/README.md) · [Versions](https://github.com/jpfroud/MonApp/releases) · [English](README.en.md)

</div>

![Un tableau Canevif : des post-it rangés par thème, trois personnes dont on voit le curseur, et la barre d’outils](docs/images/tableau.fr.png)

## Ce que l’on y fait

- **Penser ensemble.** Post-it, formes, flèches, dessin, images, tableaux et cartes mentales sur un espace sans bord. Chacun voit les autres écrire.
- **Animer.** Minuteur, votes, mode privé, sondages et quiz, présentation que tout le monde suit.
- **Partager.** Un droit par personne, des liens pour des visiteurs sans compte (en HTTPS), des commentaires avec mentions.
- **Démarrer vite.** 28 modèles, des imports PDF, Excel, Word, PowerPoint, Visio, Draw.io et Mermaid, des exports PNG, PDF, SVG, PowerPoint et CSV.
- **Administrer.** Espaces et salons, connexion d’entreprise OpenID Connect, annuaire SCIM, journal d’audit. La connexion et l’annuaire s’activent par réglage.
- **Au choix.** Une IA compatible OpenAI, que vous branchez vous-même. Sans réglage, aucun texte ne part.

L’interface est en français et en anglais, sur ordinateur et sur téléphone.

| Voter | Décrire un processus |
|---|---|
| ![Résultats d’un vote affichés sur les post-it](docs/images/vote.fr.png) | ![Schéma d’un processus en trois couloirs](docs/images/schema.fr.png) |

## Essayer

| Vous avez | Commande | Adresse |
|---|---|---|
| **Docker**, sous Linux x86-64 | `docker compose up --build` | <http://127.0.0.1:4173> |
| **Windows** et Docker Desktop | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1` | <https://localhost:8443> |
| **Kubernetes** de Docker Desktop, sous Windows | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1` | <https://localhost:8443> |

- La première se lance dans une copie de ce dépôt : `git clone https://github.com/jpfroud/MonApp.git canevif`, puis `cd canevif`.
- Les deux autres se lancent dans le dossier du ZIP d’une [version publiée](https://github.com/jpfroud/MonApp/releases), une fois extrait.
- Pour la troisième, activez d’abord Kubernetes dans les réglages de Docker Desktop.

Sous Windows, le navigateur signale un certificat inconnu : il est fabriqué sur votre PC. Créez ensuite un compte. PostgreSQL est fourni, et les données restent après un arrêt.

## Déployer

Une base Kustomize sert partout.

1. Envoyer l’image dans un registre que le cluster peut lire, et créer l’espace `canevif`.
2. Copier `kubernetes/exemple/` vers `kubernetes/chez-nous/`, puis y donner l’image, l’adresse et le stockage. L’exemple vise OpenShift ; ailleurs, y remplacer `../overlays/openshift` par `../base` et activer `ingress`.
3. Appliquer :

```bash
kubectl apply -k kubernetes/chez-nous   # sur OpenShift : oc apply -k
```

[Kubernetes et OpenShift](kubernetes/README.md) · [Plusieurs pods](docs/operations/plusieurs-pods.md) · [Sauvegarder et restaurer](docs/operations/postgresql.md) · [Exploiter](docs/operations/runbook.md)

## Comment c’est fait

```mermaid
flowchart LR
    N[Navigateurs] <-->|HTTPS et WebSocket| C[Canevif<br>Node.js 24, un ou plusieurs pods]
    C <--> P[(PostgreSQL 16)]
    P --> S[(Sauvegarde de nuit<br>sur Kubernetes)]
    C -.-> O[Connexion d’entreprise]
    C -.-> I[Serveur d’IA]
    C -.-> L[Relais d’appels LiveKit]
```

L’interface est en React et Canvas 2D. Le serveur ordonne et enregistre chaque modification avant de la confirmer. En pointillé, les services facultatifs. [Architecture](docs/architecture/overview.md) · [Décisions techniques](docs/adr/)

## Sécurité

Les droits sont contrôlés par le serveur à chaque action. L’image est sans interpréteur de commandes et tourne sans compte administrateur. La CI cherche les failles connues des dépendances npm, les secrets et les défauts de code ; l’image est analysée à la publication.

Une faille ? Suivez [SECURITY.md](SECURITY.md), sans ouvrir de ticket public. [Modèle de menaces](docs/security/threat-model.md) · [Contrôles et exceptions](docs/security/controls.md)

## Limites connues et environnements vérifiés

**Vérifié automatiquement** : parcours sous Chromium, Firefox et WebKit ; serveur sur un vrai PostgreSQL 16 ; image et installation Docker sous Linux ; manifestes acceptés par une vraie API Kubernetes ; scripts sous un vrai Windows, avec Docker et Kubernetes imités.

**Vérifié à la main** : un et plusieurs pods sur un Kubernetes jetable, avec 120 personnes simulées et des pannes provoquées ; installation et mise à jour sur le Kubernetes de Docker Desktop, sous Windows, essayées par une personne.

**Jamais essayé** : un vrai OpenShift, un cluster à plusieurs nœuds, un vrai Safari ou un vrai téléphone, un lecteur d’écran, un vrai fournisseur d’identité, un vrai modèle d’IA.

**À faire avant un usage réel** : une relecture de sécurité par une personne, et l’acceptation des [risques qui restent](docs/security/threat-model.md) par qui exploite le service. Les relectures faites jusqu’ici l’ont été par des agents d’IA. La traduction anglaise n’a pas été relue par une personne anglophone.

**Faille connue** : CVE-2026-146838, élevée, dans la bibliothèque C de l’image, sans correctif Debian. Aucune langue installée dans l’image ne l’active. [Détail et échéance](docs/security/controls.md).

**À savoir** : processeur [x86-64-v3](docs/operations/postgresql.md#processeur-nécessaire) nécessaire (Intel Core depuis 2013, AMD depuis 2015, avec AVX2), donc ni Mac Apple Silicon ni ARM ; PostgreSQL sans secours automatique ; appels de groupe avec un seul pod ; aucun courriel envoyé ; aucune recherche de virus dans les fichiers déposés.

## Contribuer

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev                                # http://127.0.0.1:5173
```

Il faut Node.js 24, pnpm 11 et PostgreSQL 16, sous Linux ou WSL. La suite est dans [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Canevif est dans le domaine public, par [The Unlicense](LICENSE) : utilisez, modifiez et redistribuez sans condition. Les icônes, émojis, polices et bibliothèques gardent [leur propre licence](THIRD-PARTY-NOTICES.txt).
