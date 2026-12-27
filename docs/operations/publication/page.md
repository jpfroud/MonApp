**Canevif est un tableau blanc collaboratif que votre équipe héberge elle-même** : [ce que l’on y fait, en images](https://github.com/jpfroud/canevif#readme).

**Mise à jour conseillée à tous.** Elle évite plusieurs pertes de texte et resserre la sécurité. PostgreSQL ne change pas.

*In English: a self-hosted collaborative whiteboard. On Windows with Docker Desktop, paste the line below in PowerShell. The interface is in English too. [README in English](https://github.com/jpfroud/canevif/blob/0567ef757bcb1f1cb865c0908ca2ae0ea4ef575b/README.en.md).*

## Installer, ou mettre à jour

**Sous Windows, avec Docker Desktop démarré.** Ouvrir PowerShell, coller cette ligne, puis Entrée :

```text
irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
```

Elle télécharge la dernière version, vérifie sa somme, puis reconnaît ce qui est sur ce PC :

- **Canevif y est déjà**, avec Docker ou Kubernetes, à un ou plusieurs pods : elle le met à jour. Comptes, tableaux, liens visiteurs et réglages sont gardés depuis `aa058e7`, `4b48470` et `17b1daa` ;
- **il n’y est pas** : elle demande comment l’installer. Pour Kubernetes, l’activer d’abord dans les réglages de Docker Desktop.

**Sous Linux, ou sur OpenShift**, et pour chaque commande pas à pas : le [guide d’installation](https://github.com/jpfroud/canevif/releases/download/v1.0.2/GUIDE.md).

**Pour revenir** à la version d’avant : la commande de votre installation suivie de `-Retour`, dans le dossier `Canevif\canevif-1.0.2`. Vos données d’aujourd’hui sont gardées.

## À savoir avant de mettre à jour

- **Depuis la 1.0.0 ou la 1.0.1**, `-MettreAJour` marche aussi, dans le dossier de votre version, par exemple `Canevif\canevif-1.0.1`. Depuis une version d’avant, prendre la ligne ci-dessus.
- **Un court arrêt** : environ 15 secondes avec Docker, 7 à 23 secondes à un pod. À plusieurs pods, le service continue.
- **Il faut un processeur récent** : Intel Core depuis 2013, AMD depuis 2015 (x86-64-v3, avec AVX2). Le script le vérifie avant d’arrêter la version en place.
- **Ne jamais supprimer** les volumes Docker `canevif-app_…`, ni l’espace Kubernetes `canevif` ou `canevif-pods` : vos données y sont.

## Corrigé depuis la 1.0.1

- **Visiteurs** : ce qu’ils tapent pendant une coupure n’est plus perdu, et une liaison lente ne les met plus dehors. Dans une grille, `Tab` ouvre le post-it suivant.
- **Mode privé** : un texte refusé revient toujours à son auteur, même si la note a été supprimée entre-temps.
- **Coupure pendant un geste** : objet déplacé, zone étirée ou flèche en cours restent où vous les avez lâchés.
- **Annuler et rétablir** : une forme retrouve son texte, un objet remis garde ses étapes d’avant.
- **Ouverture** : si le serveur tarde, la page l’attend, au lieu de rester blanche ou de montrer la connexion.
- **Sécurité** : un droit retiré pendant la préparation d’une réponse est vérifié de nouveau avant l’envoi.
- **Modèles, fichiers, recherche, neige** : textes lisibles sur le fond « Nuit », CSV d’Excel avec ses accents, « coeur » trouve « cœur », neige posée sur les post-it.

[Toutes les nouveautés](https://github.com/jpfroud/canevif/blob/0567ef757bcb1f1cb865c0908ca2ae0ea4ef575b/CHANGELOG.md)

## Limites connues

- **Avant un usage réel, une personne doit relire la sécurité** et accepter les [risques qui restent](https://github.com/jpfroud/canevif/blob/0567ef757bcb1f1cb865c0908ca2ae0ea4ef575b/docs/security/threat-model.md). Les relectures faites jusqu’ici l’ont été par des agents d’IA.
- **Une faille connue, haute, sans correctif** : CVE-2026-146838, dans la bibliothèque C de l’image. Les fichiers où elle se trouve sont retirés. Le propriétaire du projet l’accepte pour les versions 1.0.x, jusqu’au 24 mars 2027.
- **Le système de l’image de PostgreSQL**, CentOS Stream 10, garde 17 failles, 16 hautes et une critique (CVE-2026-144304), que son éditeur n’a pas encore corrigées. Un agent les a lues une par une, sans trouver de chemin à travers Canevif. Le propriétaire du projet les accepte pour les versions 1.0.x, jusqu’au 24 mars 2027 ou dès qu’une image corrigée existe. La base n’est pas ouverte hors de Docker ou du cluster ; sur Kubernetes, vérifier que vos règles réseau sont appliquées.
- **Jamais essayé** : un vrai OpenShift, un cluster à plusieurs nœuds, un vrai Safari, un vrai téléphone, un lecteur d’écran, un vrai fournisseur d’identité, un vrai modèle d’IA. Cette version n’a pas été essayée sur un vrai Docker Desktop.
- **Appels de groupe** : avec un seul pod. **Courriels** : aucun n’est envoyé. **Virus** : les fichiers déposés ne sont pas analysés.
- **Les liens visiteurs sont permis par défaut.** Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.

Le guide donne les défauts connus et la taille d’installation mesurée.

## Vérifications

- **Parcours automatiques** dans le navigateur : 3 000 réussis avec Chromium, 2 961 avec Firefox, 2 963 avec WebKit, sans échec. [Passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52101799069).
- **Essais du serveur**, sur un vrai PostgreSQL : 3 976 réussis. Cinq écarts attendus : ils demandent ce que PostgreSQL n’a pas.
- **Mise à jour depuis la 1.0.1**, avec son vrai ZIP, par la ligne ci-dessus et par `-MettreAJour`, puis retour, puis nouvelle mise à jour : réussie avec Docker, Kubernetes à un pod et à plusieurs. Jetons et liens visiteurs marchent encore. Tables comparées à chaque passage : 228 sur Kubernetes, 211 avec Docker Compose seul, toutes identiques.
- **Depuis la 1.0.0 et `17b1daa`** avec Docker, et depuis `4b48470` en passant par elle : données gardées, retour possible, anciens volumes effacés sur demande.
- **À plusieurs pods, aucune demande refusée** pendant la mise à jour : 988 lectures et 201 écritures, 0,3 seconde d’attente au plus.
- **À plusieurs, réseau malmené** : une soixantaine de parties à quatre pages, dont neuf sur ce code, avec coupures, serveurs figés ou arrêtés. Aucune écriture confirmée perdue ni doublée, aucun texte privé montré avant la fin de sa manche.
- **Gestes au hasard** : une centaine de parcours de 100 à 200 gestes, sous les trois moteurs. Aucune page figée, aucun plantage.
- **Ces essais ont été faits sous Linux**, avec PowerShell 7 et un Kubernetes jetable. Sous un vrai Windows, PowerShell 5.1 et 7, les scripts sont joués avec Docker et Kubernetes imités.
- **Image** : seule alerte haute ou critique, CVE-2026-146838 ; aucun secret ; aucune faille de Node.js connue d’OSV au 27 décembre 2026.
- **Une première version candidate** a été écartée : quatre essais automatiques y échouaient. Les quatre causes étaient dans les essais, corrigés ; l’application est la même.
- **Se perd encore**, comme dans la 1.0.1 : les traits d’un croquis pas enregistré quand le mode privé commence. Le guide dit quoi faire en attendant.

## Fichiers

| Fichier | Contenu |
|---|---|
| `canevif-1.0.2.zip` | L’image Linux x86-64, les scripts Windows, les fichiers Compose et Kubernetes, le guide, la licence et celles des composants |
| `installer.ps1` | Le script que lit la ligne à coller |
| `GUIDE.md` | Installer, mettre à jour, revenir, défauts connus |
| `SBOM-CANEVIF.cdx.json` | Les composants de l’image, au format CycloneDX |
| `SHA256SUMS.txt` | Les sommes SHA-256 des quatre autres |

Vérifier soi-même, dans le dossier des fichiers : `sha256sum --strict -c SHA256SUMS.txt`.

[Licence](https://github.com/jpfroud/canevif/blob/0567ef757bcb1f1cb865c0908ca2ae0ea4ef575b/LICENSE) · [Composants tiers](https://github.com/jpfroud/canevif/blob/0567ef757bcb1f1cb865c0908ca2ae0ea4ef575b/THIRD-PARTY-NOTICES.txt) · [Signaler une faille](https://github.com/jpfroud/canevif/blob/0567ef757bcb1f1cb865c0908ca2ae0ea4ef575b/SECURITY.md)

Commit 0567ef757bcb1f1cb865c0908ca2ae0ea4ef575b
