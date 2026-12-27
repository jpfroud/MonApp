**Canevif est un tableau blanc collaboratif que votre équipe héberge elle-même** : [ce que l’on y fait, en images](https://github.com/jpfroud/MonApp#readme).

**Mettez à jour depuis la 1.0.0.** Un clic droit sur certains objets y fige la page. Cette version le corrige. PostgreSQL ne change pas.

*In English: a self-hosted collaborative whiteboard. On Windows with Docker Desktop, paste the line below in PowerShell. The interface is in English too. [README in English](https://github.com/jpfroud/MonApp/blob/65ec88536545314d09829bceb480919564674a07/README.en.md).*

## Installer, ou mettre à jour

**Sous Windows, avec Docker Desktop démarré.** Ouvrir PowerShell, coller cette ligne, puis Entrée :

```text
irm https://github.com/jpfroud/MonApp/releases/latest/download/installer.ps1 | iex
```

Elle télécharge la dernière version, vérifie sa somme, puis reconnaît ce qui est sur ce PC :

- **Canevif y est déjà**, avec Docker ou Kubernetes, à un ou plusieurs pods : elle le met à jour. Comptes, tableaux, liens visiteurs et réglages sont gardés depuis `aa058e7`, `4b48470` et `17b1daa` ;
- **il n’y est pas** : elle demande comment l’installer. Pour Kubernetes, l’activer d’abord dans les réglages de Docker Desktop.

**Sous Linux, ou sur OpenShift**, et pour chaque commande pas à pas : le [guide d’installation](https://github.com/jpfroud/MonApp/releases/download/v1.0.1/GUIDE.md).

**Pour revenir** à la version d’avant : la commande de votre installation suivie de `-Retour`, dans le dossier `Canevif\canevif-1.0.1`. Vos données d’aujourd’hui sont gardées.

## À savoir avant de mettre à jour

- **Depuis la 1.0.0**, `-MettreAJour` marche aussi, dans le dossier `Canevif\canevif-1.0.0`. Depuis une version d’avant, prendre la ligne ci-dessus.
- **Un court arrêt** : environ 20 secondes avec Docker, 7 à 23 secondes à un pod. À plusieurs pods, le service continue.
- **Il faut un processeur récent** : Intel Core depuis 2013, AMD depuis 2015 (x86-64-v3, avec AVX2). Le script le vérifie avant d’arrêter la version en place.
- **Ne jamais supprimer** les volumes Docker `canevif-app_…`, ni l’espace Kubernetes `canevif` ou `canevif-pods` : vos données y sont.

## Corrigé depuis la 1.0.0

- **Page figée par un clic droit**, ou en choisissant plusieurs objets : cela touchait environ 0,2 % des places des post-it et 1 % des tailles dessinées. Ce qui était enregistré n’était pas touché.
- **Mode privé** : un texte reçu juste après la fin ne se montre plus à tout le monde ; il revient à son auteur.
- **Réseau ou serveur lent** : un objet lâché par une autre personne, ou son texte, ne repasse plus un instant par son ancien état.
- **Serveur figé quelques secondes** : les personnes actives ne sont plus déconnectées.
- **Neige** : de vrais flocons, qui suivent le tableau. Elle reste éteinte par défaut, et pour soi seul.

[Toutes les nouveautés](https://github.com/jpfroud/MonApp/blob/65ec88536545314d09829bceb480919564674a07/CHANGELOG.md)

## Limites connues

- **Avant un usage réel, une personne doit relire la sécurité** et accepter les [risques qui restent](https://github.com/jpfroud/MonApp/blob/65ec88536545314d09829bceb480919564674a07/docs/security/threat-model.md). Les relectures faites jusqu’ici l’ont été par des agents d’IA.
- **Une faille connue, haute, sans correctif** : CVE-2026-146838, dans la bibliothèque C de l’image. Les fichiers où elle se trouve sont retirés. Le propriétaire du projet l’accepte pour les versions 1.0.x, jusqu’au 24 mars 2027.
- **Le système de l’image de PostgreSQL**, CentOS Stream 10, garde 17 failles, 16 hautes et une critique (CVE-2026-144304), que son éditeur n’a pas encore corrigées. Un agent les a lues une par une, sans trouver de chemin à travers Canevif. Le propriétaire du projet les accepte pour les versions 1.0.x, jusqu’au 24 mars 2027 ou dès qu’une image corrigée existe. La base n’est pas ouverte hors de Docker ou du cluster ; sur Kubernetes, vérifier que vos règles réseau sont appliquées.
- **Jamais essayé** : un vrai OpenShift, un cluster à plusieurs nœuds, un vrai Safari, un vrai téléphone, un lecteur d’écran, un vrai fournisseur d’identité, un vrai modèle d’IA. Cette version n’a pas été essayée sur un vrai Docker Desktop.
- **Appels de groupe** : avec un seul pod. **Courriels** : aucun n’est envoyé. **Virus** : les fichiers déposés ne sont pas analysés.
- **Les liens visiteurs sont permis par défaut.** Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.

Le guide donne les défauts connus et la taille d’installation mesurée.

## Vérifications

- **Parcours automatiques** dans le navigateur : 2 928 réussis avec Chromium, 2 890 avec Firefox, 2 892 avec WebKit, sans échec. [Passe complète du commit](https://github.com/jpfroud/MonApp/actions/runs/52022971415).
- **Essais du serveur**, sur un vrai PostgreSQL : 3 926 réussis. Cinq écarts attendus : ils demandent ce que PostgreSQL n’a pas.
- **Le clic droit qui figeait la page**, rejoué avec les vraies images : il fige la 1.0.0, pas la 1.0.1.
- **Mise à jour depuis la 1.0.0**, avec son vrai ZIP, par la ligne ci-dessus et par `-MettreAJour`, puis retour, puis nouvelle mise à jour : 228 tables identiques chaque fois, avec Docker, Kubernetes à un pod et à plusieurs. Jetons et liens visiteurs marchent encore.
- **Depuis `17b1daa`**, et depuis `4b48470` en passant par elle : données gardées, retour possible, anciens volumes effacés sur demande.
- **À plusieurs pods, aucune demande refusée** pendant la mise à jour : 1 031 lectures et 209 écritures, 0,2 seconde d’attente au plus.
- **Ces essais ont été faits sous Linux**, avec PowerShell 7 et un Kubernetes jetable. Sous un vrai Windows, PowerShell 5.1 et 7, les scripts sont joués avec Docker et Kubernetes imités.
- **Image** : seule alerte haute ou critique, CVE-2026-146838 ; aucun secret ; aucune faille de Node.js connue d’OSV au 27 décembre 2026.
- **Pendant la préparation**, sur une version candidate précédente, un parcours a échoué une fois sous WebKit, le moteur de Safari : un outil glissé depuis la barre, juste après une création, n’a rien posé. Rien ne se perd et le geste se refait. 89 répétitions n’ont rien reproduit, et la cause n’est pas établie. Aucun échec sur cette version.
- **La page figée une vingtaine de secondes**, vue une fois avant la 1.0.0 sous WebKit en enregistrant un tableau de cellules, n’a pas reparu. Sa cause n’est toujours pas connue.
- **Défauts connus chez les visiteurs**, déjà dans la 1.0.0 : les lettres tapées pendant une coupure de la liaison se perdent sans message ; dans une zone en grille, Tab après un post-it n’ouvre pas le suivant et la suite n’est pas écrite. Le guide dit quoi faire en attendant.

## Fichiers

| Fichier | Contenu |
|---|---|
| `canevif-1.0.1.zip` | L’image Linux x86-64, les scripts Windows, les fichiers Compose et Kubernetes, le guide, la licence et celles des composants |
| `installer.ps1` | Le script que lit la ligne à coller |
| `GUIDE.md` | Installer, mettre à jour, revenir, défauts connus |
| `SBOM-CANEVIF.cdx.json` | Les composants de l’image, au format CycloneDX |
| `SHA256SUMS.txt` | Les sommes SHA-256 des quatre autres |

Vérifier soi-même, dans le dossier des fichiers : `sha256sum --strict -c SHA256SUMS.txt`.

[Licence](https://github.com/jpfroud/MonApp/blob/65ec88536545314d09829bceb480919564674a07/LICENSE) · [Composants tiers](https://github.com/jpfroud/MonApp/blob/65ec88536545314d09829bceb480919564674a07/THIRD-PARTY-NOTICES.txt) · [Signaler une faille](https://github.com/jpfroud/MonApp/blob/65ec88536545314d09829bceb480919564674a07/SECURITY.md)

Commit 65ec88536545314d09829bceb480919564674a07
