**Canevif est un tableau blanc collaboratif que votre équipe héberge elle-même** : [ce que l’on y fait, en images](https://github.com/jpfroud/canevif#readme).

**Mise à jour conseillée à tous.** Elle évite des suppressions par erreur et des pertes de texte, et renforce les connexions. **En HTTPS, chacun se reconnecte une fois.** PostgreSQL ne change pas.

*In English: a self-hosted collaborative whiteboard. On Windows with Docker Desktop, paste the line below in PowerShell. The interface is in English too. [README in English](https://github.com/jpfroud/canevif/blob/314df6d0131a8d0e63ef72b161cf83aa1b09d454/README.en.md).*

## Installer, ou mettre à jour

**Sous Windows, avec Docker Desktop démarré.** Ouvrir PowerShell, coller cette ligne, puis Entrée :

```text
irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
```

Elle télécharge la dernière version, vérifie sa somme, puis reconnaît ce qui est sur ce PC :

- **Canevif y est déjà**, avec Docker ou Kubernetes, à un ou plusieurs pods : elle le met à jour. Comptes, tableaux, liens visiteurs et réglages sont gardés depuis `aa058e7`, `4b48470` et `17b1daa` ;
- **il n’y est pas** : elle demande comment l’installer. Pour Kubernetes, l’activer d’abord dans les réglages de Docker Desktop.

**Sous Linux, ou sur OpenShift**, et pour chaque commande pas à pas : le [guide d’installation](https://github.com/jpfroud/canevif/releases/download/v1.0.4/GUIDE.md).

**Pour revenir** à la version d’avant : la commande de votre installation suivie de `-Retour`, dans le dossier `Canevif\canevif-1.0.4`. Vos données d’aujourd’hui sont gardées.

## À savoir avant de mettre à jour

- **En HTTPS, chacun se reconnecte une fois**, avec le même compte. À plusieurs pods, cela peut arriver deux fois pendant la mise à jour. Une connexion par l’organisation commencée à cet instant peut être à refaire. Ce qui a été fait pendant l’arrêt s’enregistre après la reconnexion, sauf si une autre personne a changé la même chose : la page le dit.
- **Restaurer une sauvegarde ferme maintenant les accès qu’elle contient** : sessions, liens visiteurs, jetons, intégrations et invitations. La commande l’annonce avant. Prévoir de recréer les liens utiles. `-Retour`, lui, garde les liens et les jetons.
- **Depuis la 1.0.0 et les suivantes**, `-MettreAJour` marche aussi, dans le dossier de votre version, par exemple `Canevif\canevif-1.0.3`. Depuis une version d’avant, prendre la ligne ci-dessus.
- **Le dépôt a changé de nom** : `jpfroud/canevif`. Les versions 1.0.0 à 1.0.2 cherchent encore l’ancien, et GitHub les redirige. Vu le 28 décembre 2026 [sur un vrai Windows](https://github.com/jpfroud/canevif/actions/runs/52250633130) : liste des versions lue, fichier téléchargé, rien d’installé. Si la mise à jour s’arrête, rien n’a changé chez vous : prendre la ligne ci-dessus.
- **Un court arrêt** : 15 à 25 secondes avec Docker, 7 à 30 secondes à un pod. À plusieurs pods, le service continue.
- **Il faut un processeur récent** : Intel Core depuis 2013, AMD depuis 2015 (x86-64-v3, avec AVX2). Le script le vérifie avant d’arrêter la version en place.
- **Ne jamais supprimer** les volumes Docker `canevif-app_…`, ni l’espace Kubernetes `canevif` ou `canevif-pods` : vos données y sont.

## Changé depuis la 1.0.3

- **`Suppr` et `Retour arrière`** n’effacent un objet que depuis le tableau, jamais depuis un bouton, un volet, un menu ou un champ. Dans des cellules choisies, ils les vident.
- **Votre texte vous revient** si quelqu’un supprime l’objet, retire votre droit ou lance un mode privé pendant que vous écrivez.
- **Fermer une fenêtre** avec une longue saisie demande d’abord confirmation.
- **À plusieurs** : une coupure, une annulation ou une suppression n’efface plus ce qu’une autre personne vient de changer.
- **Tableaux de cellules** : copier, couper et coller plusieurs cellules, dates triées dans le temps, codes postaux gardés à l’import d’Excel.
- **Grandes sélections** : déplacer 1 000 objets s’enregistre en 3 secondes environ, au lieu de 15.
- **Connexions** : un appareil déjà connu garde sa propre part d’essais ; « Mon compte » montre l’identité d’organisation associée et permet de la retirer.

[Toutes les nouveautés](https://github.com/jpfroud/canevif/blob/314df6d0131a8d0e63ef72b161cf83aa1b09d454/CHANGELOG.md)

## Limites connues

- **Avant un usage réel, une personne doit relire la sécurité** et accepter les [risques qui restent](https://github.com/jpfroud/canevif/blob/314df6d0131a8d0e63ef72b161cf83aa1b09d454/docs/security/threat-model.md). Les relectures faites jusqu’ici l’ont été par des agents d’IA.
- **Une faille connue, haute, sans correctif** : CVE-2026-146838, dans la bibliothèque C de l’image. Les fichiers où elle se trouve sont retirés. Le propriétaire du projet l’accepte pour les versions 1.0.x, jusqu’au 24 mars 2027.
- **Le système de l’image de PostgreSQL**, CentOS Stream 10, garde 17 failles, 16 hautes et une critique (CVE-2026-144304), que son éditeur n’a pas encore corrigées. Un agent les a lues une par une, sans trouver de chemin à travers Canevif. Le propriétaire du projet les accepte pour les versions 1.0.x, jusqu’au 24 mars 2027 ou dès qu’une image corrigée existe. La base n’est pas ouverte hors de Docker ou du cluster ; sur Kubernetes, vérifier que vos règles réseau sont appliquées.
- **Une faille de plus dans cette image de PostgreSQL**, CVE-2026-155333, haute, dans `vim`, sans correctif. Le fichier fautif n’y est pas. Le propriétaire du projet l’accepte aux mêmes conditions.
- **110 visiteurs qui écrivent tous en même temps**, avec 20 membres sur 1 000 objets : le serveur peut s’arrêter jusqu’à 0,4 seconde. Avec la 1.0.3, 1,4 seconde. Si une seule personne écrit : moins de 0,1 seconde.
- **Case décochée avec Espace, puis texte tapé aussitôt** dans la même cellule : la page peut croire que quelqu’un d’autre l’a changée. Le texte reste dans la cellule, à valider de nouveau.
- **Texte mis en forme que quelqu’un d’autre vient de changer** : le vôtre reste affiché, avec un message. Le copier avant de fermer.
- **Firefox, X tenu sur un objet choisi** : l’agrandissement peut disparaître aussitôt. Bouger un peu la souris sans lâcher X.
- **Fond d’un texte** : absent d’une version enregistrée du tableau et de l’archive JSON.
- **Jamais essayé** : un vrai OpenShift, un cluster à plusieurs nœuds, un vrai Safari, un vrai téléphone, un lecteur d’écran, un vrai fournisseur d’identité, un vrai modèle d’IA. Cette version n’a pas été essayée sur un vrai Docker Desktop.
- **Appels de groupe** : avec un seul pod. **Courriels** : aucun n’est envoyé. **Virus** : les fichiers déposés ne sont pas analysés.
- **Les liens visiteurs sont permis par défaut.** Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.

Le guide donne les défauts connus et la taille d’installation mesurée.

## Vérifications

- **Parcours automatiques** dans le navigateur : 3 200 réussis avec Chromium, 3 160 avec Firefox, 3 162 avec WebKit. [Passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52303374607), verte au second essai : au premier, un parcours WebKit avait échoué, sur la case décochée des limites ci-dessus.
- **Essais du serveur**, sur un vrai PostgreSQL : 4 080 réussis. Cinq écarts attendus : ils demandent ce que PostgreSQL n’a pas.
- **Mise à jour depuis la 1.0.3 et la 1.0.2**, avec leurs vrais ZIP, puis retour, puis nouvelle mise à jour : réussie avec Docker, Kubernetes à un pod et à plusieurs. Jetons et liens visiteurs marchent encore.
- **Depuis la 1.0.0**, avec Docker et Kubernetes à un pod : données gardées, retour possible.
- **À plusieurs pods, aucune demande refusée** pendant la mise à jour : 579 lectures et 117 écritures, 0,3 seconde d’attente au plus, et une reconnexion.
- **Pages et serveurs de deux versions** : une page de la 1.0.3 devant un serveur 1.0.4, l’inverse, et un pod de chaque. Rien de perdu.
- **À plusieurs, réseau malmené**, sur ce commit : 23 parties avec lenteurs, coupures, serveurs figés ou arrêtés. Aucune écriture perdue ni doublée. Les parties d’avant ont trouvé cinq défauts, corrigés et rejoués.
- **120 personnes qui écrivent ensemble**, sur un état un peu plus ancien du code : 66 000 modifications, aucune perdue, délais semblables à ceux de la 1.0.3.
- **Relectures** par des agents d’IA : le code entier de cette version, puis deux fois ses corrections. Un défaut bloquant et huit importants trouvés, tous corrigés. La toute dernière correction n’a pas été relue.
- **Ces essais ont été faits sous Linux**, avec PowerShell 7 et un Kubernetes jetable. Un serveur local y tient la place de GitHub. Sous un vrai Windows, PowerShell 5.1 et 7, les scripts sont joués avec Docker et Kubernetes imités.
- **Image** : seule alerte haute ou critique, CVE-2026-146838 ; aucun secret ; aucune faille de Node.js connue d’OSV au 28 décembre 2026.

## Fichiers

| Fichier | Contenu |
|---|---|
| `canevif-1.0.4.zip` | L’image Linux x86-64, les scripts Windows, les fichiers Compose et Kubernetes, le guide, la licence et celles des composants |
| `installer.ps1` | Le script que lit la ligne à coller |
| `GUIDE.md` | Installer, mettre à jour, revenir, défauts connus |
| `SBOM-CANEVIF.cdx.json` | Les composants de l’image, au format CycloneDX |
| `SHA256SUMS.txt` | Les sommes SHA-256 des quatre autres |

Vérifier soi-même, dans le dossier des fichiers : `sha256sum --strict -c SHA256SUMS.txt`.

[Licence](https://github.com/jpfroud/canevif/blob/314df6d0131a8d0e63ef72b161cf83aa1b09d454/LICENSE) · [Composants tiers](https://github.com/jpfroud/canevif/blob/314df6d0131a8d0e63ef72b161cf83aa1b09d454/THIRD-PARTY-NOTICES.txt) · [Signaler une faille](https://github.com/jpfroud/canevif/blob/314df6d0131a8d0e63ef72b161cf83aa1b09d454/SECURITY.md)

Commit 314df6d0131a8d0e63ef72b161cf83aa1b09d454
