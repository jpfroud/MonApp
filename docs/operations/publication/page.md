**Canevif est un tableau blanc collaboratif que votre équipe héberge elle-même** : [ce que l’on y fait, en images](https://github.com/jpfroud/canevif#readme).

**Mise à jour conseillée à tous.** Reprenez vos tableaux de Mural sans administrateur, et partez de 118 modèles. **Depuis la 1.0.4, personne ne se reconnecte.** La base ne change pas.

*In English: a self-hosted collaborative whiteboard. On Windows with Docker Desktop, paste the line below in PowerShell. The interface is in English too. [README in English](https://github.com/jpfroud/canevif/blob/38c98ceca596a583e8ea04de9acdbc701e7f6522/README.en.md).*

## Installer, ou mettre à jour

**Sous Windows, avec Docker Desktop démarré.** Ouvrir PowerShell, coller cette ligne, puis Entrée :

```text
irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
```

Elle télécharge la dernière version, vérifie sa somme, puis reconnaît ce qui est sur ce PC :

- **Canevif y est déjà**, avec Docker ou Kubernetes, à un ou plusieurs pods : elle le met à jour. Comptes, tableaux, liens visiteurs et réglages sont gardés depuis `aa058e7`, `4b48470` et `17b1daa` ;
- **il n’y est pas** : elle demande comment l’installer. Pour Kubernetes, l’activer d’abord dans les réglages de Docker Desktop.

**Sous Linux, ou sur OpenShift**, et pour chaque commande pas à pas : le [guide d’installation](https://github.com/jpfroud/canevif/releases/download/v1.0.11/GUIDE.md).

**Pour revenir** à la version d’avant : la commande de votre installation suivie de `-Retour`, dans le dossier `Canevif\canevif-1.0.11`. Vos données d’aujourd’hui sont gardées.

## À savoir avant de mettre à jour

- **Depuis la 1.0.5 ou avant : dès la mise à jour, un éditeur peut inviter sur son tableau, et tout membre peut créer un salon.** Pour réserver ces droits : « Administration de l’espace », « Partage et visiteurs », « Ce que les membres peuvent faire ».
- **Depuis la 1.0.5 ou avant, si l’IA est réglée avec `CANEVIF_AI_PERSONAL_BOARDS=0`**, nommer d’abord les espaces autorisés dans `CANEVIF_AI_SPACES`. Sans cette liste, l’IA se ferme partout. [Réglages de l’IA](https://github.com/jpfroud/canevif/blob/38c98ceca596a583e8ea04de9acdbc701e7f6522/docs/operations/ia-installation.md#limites)
- **Depuis la 1.0.3 ou avant, en HTTPS, chacun se reconnecte une fois**, avec le même compte ; deux au plus à plusieurs pods. **Depuis la 1.0.4, non.** Ce qui a été fait pendant l’arrêt s’enregistre ensuite, sauf si une autre personne a changé la même chose : la page le dit.
- **La base ne change pas depuis la 1.0.6.** Depuis une version d’avant, une étape s’y ajoute pendant le service. Le retour à la version d’avant reste possible.
- **Restaurer une sauvegarde ferme les accès qu’elle contient** : sessions, liens visiteurs, jetons, intégrations et invitations. La commande l’annonce avant. Prévoir de recréer les liens utiles. `-Retour`, lui, garde les liens et les jetons.
- **Depuis la 1.0.0 et les suivantes**, `-MettreAJour` marche aussi, dans le dossier de votre version, par exemple `Canevif\canevif-1.0.10`. Depuis une version d’avant, prendre la ligne ci-dessus. **S’il s’arrête sur « Access to the path… is denied »**, ou « L’accès au chemin… est refusé », la prendre aussi : c’est un défaut de la 1.0.9 et des versions d’avant.
- **Le dépôt a changé de nom** : `jpfroud/canevif`. Les versions 1.0.0 à 1.0.2 cherchent encore l’ancien, et GitHub les redirige. Vu le 28 décembre 2026 [sur un vrai Windows](https://github.com/jpfroud/canevif/actions/runs/52250633130) : liste des versions lue, fichier téléchargé, rien d’installé. Si la mise à jour s’arrête, rien n’a changé chez vous : prendre la ligne ci-dessus.
- **Un court arrêt** : 15 à 25 secondes avec Docker, 7 à 30 secondes à un pod. À plusieurs pods, le service continue.
- **Il faut un processeur récent** : Intel Core depuis 2013, AMD depuis 2015 (x86-64-v3, avec AVX2). Le script le vérifie avant d’arrêter la version en place.
- **Ne jamais supprimer** les volumes Docker `canevif-app_…`, ni l’espace Kubernetes `canevif` ou `canevif-pods` : vos données y sont.

## Changé depuis la 1.0.10

- **« Venir de Mural », sur l’accueil** : exportez votre tableau en PDF, déposez-le, et retrouvez des post-it, formes, textes et zones modifiables. Ce qui n’est pas reconnu reste une image à sa place. Le fichier se lit dans votre navigateur ; seul le tableau obtenu s’enregistre.
- **118 modèles au lieu de 28**, en français et en anglais, avec leur durée et le nombre de personnes.
- **Lettres tapées pendant que s’ouvre la fenêtre d’un texte rendu** : elles ne se perdent plus.

[Toutes les nouveautés](https://github.com/jpfroud/canevif/blob/38c98ceca596a583e8ea04de9acdbc701e7f6522/CHANGELOG.md)

## Limites connues

- **Venir de Mural** : essayé sur un seul vrai export, sans image, flèche ni objet tourné. Comparez à l’original. Les commentaires, les votes et les auteurs ne sont pas dans le PDF. Un fichier très chargé peut retenir la page quelques secondes.
- **Avant un usage réel, une personne doit relire la sécurité** et accepter les [risques qui restent](https://github.com/jpfroud/canevif/blob/38c98ceca596a583e8ea04de9acdbc701e7f6522/docs/security/threat-model.md). Les relectures faites jusqu’ici l’ont été par des agents d’IA.
- **Une faille connue, haute, sans correctif** : CVE-2026-146838, dans la bibliothèque C de l’image. Les fichiers où elle se trouve sont retirés. Le propriétaire du projet l’accepte pour les versions 1.0.x, jusqu’au 24 mars 2027.
- **Le système de l’image de PostgreSQL**, CentOS Stream 10, garde 17 failles, 16 hautes et une critique (CVE-2026-144304), que son éditeur n’a pas encore corrigées. Un agent les a lues une par une, sans trouver de chemin à travers Canevif. Le propriétaire du projet les accepte pour les versions 1.0.x, jusqu’au 24 mars 2027 ou dès qu’une image corrigée existe. La base n’est pas ouverte hors de Docker ou du cluster ; sur Kubernetes, vérifier que vos règles réseau sont appliquées.
- **Une faille de plus dans cette image de PostgreSQL**, CVE-2026-155333, haute, dans `vim`, sans correctif. Le fichier fautif n’y est pas. Le propriétaire du projet l’accepte aux mêmes conditions.
- **Une autre, toute récente, dans le même `vim`**, CVE-2026-160591, haute, sans correctif. Elle demande un réglage éteint dans cette image, et un terminal déjà ouvert dans le conteneur. La 1.0.5 l’a aussi. Le propriétaire du projet l’accepte aux mêmes conditions.
- **CVE-2026-159452**, haute, dans la bibliothèque SQLite, sans correctif : dans l’image de PostgreSQL, qui ne s’en sert pas, et dans Node.js 24.24.0, dans l’image de Canevif. D’après le code, Canevif n’y ouvre qu’une base vide, en mémoire, jamais un fichier. Aucun chemin trouvé. La 1.0.10 est dans le même cas. Le propriétaire du projet l’accepte pour les versions 1.0.x, jusqu’au 24 mars 2027 ou dès qu’une version corrigée existe.
- **110 visiteurs qui écrivent tous en même temps** : le serveur peut s’arrêter un instant, 0,4 seconde au plus mesurée avec la 1.0.4. Rien ne se perd.
- **Deux personnes qui récrivent le même mot d’un texte mis en forme, ou de la même cellule** : votre texte vous est rendu, à copier. Ailleurs, vos deux textes se réunissent.
- **Fond d’un texte** : absent des versions de tableau enregistrées avant la 1.0.5. Une version plus ancienne de Canevif refuse une archive JSON qui en contient.
- **Kubernetes à un seul pod, première mise à jour depuis la 1.0.5 ou avant** : une demande partie à cet instant peut rester sans réponse une à deux minutes. Recharger la page.
- **Tableau classifié** : son propriétaire peut changer sa classification, puis le déplacer vers un autre de ses espaces. Pour le garder, régler sa conservation.
- **Archive JSON avec des étapes masquées** : une version de Canevif plus ancienne la refuse.
- **Jamais essayé** : un vrai OpenShift, un cluster de plusieurs vraies machines, un vrai Safari, un vrai téléphone, un lecteur d’écran, un vrai fournisseur d’identité, un vrai modèle d’IA. Cette version n’a pas été essayée sur un vrai Docker Desktop.
- **Appels de groupe** : avec un seul pod. **Courriels** : aucun n’est envoyé. **Virus** : les fichiers déposés ne sont pas analysés.
- **Les liens visiteurs sont permis par défaut.** Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.

Le guide donne les défauts connus et la taille d’installation mesurée.

## Vérifications

- **Parcours automatiques** dans le navigateur : 3 955 réussis avec Chromium, 3 912 avec Firefox, 3 916 avec WebKit. [Passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/53018559787), verte. Deux travaux y ont échoué une fois, puis réussi sans aucun changement : le détail est à la fin du guide.
- **Essais du serveur**, sur un vrai PostgreSQL : 4 588 réussis dans la même passe. Cinq écarts attendus : ils demandent ce que PostgreSQL n’a pas.
- **Installation sous un vrai Windows**, PowerShell 5.1 et 7, un autre programme tenant les fichiers : elle aboutit toujours.
- **Mise à jour depuis la 1.0.10 et la 1.0.9**, avec leurs vrais ZIP, puis retour, puis nouvelle mise à jour : réussie avec Docker, par la ligne à coller et par `-MettreAJour`, puis avec Kubernetes à un et à plusieurs pods.
- **À plusieurs pods, aucune demande refusée** pendant la mise à jour et le retour : 0,2 seconde d’attente au plus.
- **Pas rejoué** : les gestes au hasard, la charge à 120 personnes, les pages et serveurs de deux versions et la comparaison des tables datent de la [1.0.9](https://github.com/jpfroud/canevif/releases/tag/v1.0.9). La base et les échanges entre pages ne changent pas depuis. Un défaut ancien, sans perte, reste ouvert : dans une carte mentale, annuler un long texte puis pousser la sélection au même instant peut laisser des nœuds écartés.
- **Relectures** par des agents d’IA, lot par lot puis d’ensemble : aucun point bloquant à la dernière passe ; les points importants sont corrigés.
- **Les mises à jour ont été jouées sous Linux**, avec PowerShell 7 et un Kubernetes jetable. Un serveur local y tient la place de GitHub. Sous un vrai Windows, PowerShell 5.1 et 7, les scripts sont joués avec Docker et Kubernetes imités.
- **Image** : seule alerte haute ou critique, CVE-2026-146838 ; aucun secret ; aucune faille de Node.js connue d’OSV au 31 décembre 2026.

## Fichiers

| Fichier | Contenu |
|---|---|
| `canevif-1.0.11.zip` | L’image Linux x86-64, les scripts Windows, les fichiers Compose et Kubernetes, le guide, la licence et celles des composants |
| `installer.ps1` | Le script que lit la ligne à coller |
| `GUIDE.md` | Installer, mettre à jour, revenir, défauts connus |
| `SBOM-CANEVIF.cdx.json` | Les composants de l’image, au format CycloneDX |
| `SHA256SUMS.txt` | Les sommes SHA-256 des quatre autres |

Vérifier soi-même, dans le dossier des fichiers : `sha256sum --strict -c SHA256SUMS.txt`.

[Licence](https://github.com/jpfroud/canevif/blob/38c98ceca596a583e8ea04de9acdbc701e7f6522/LICENSE) · [Composants tiers](https://github.com/jpfroud/canevif/blob/38c98ceca596a583e8ea04de9acdbc701e7f6522/THIRD-PARTY-NOTICES.txt) · [Signaler une faille](https://github.com/jpfroud/canevif/blob/38c98ceca596a583e8ea04de9acdbc701e7f6522/SECURITY.md)

Commit 38c98ceca596a583e8ea04de9acdbc701e7f6522
