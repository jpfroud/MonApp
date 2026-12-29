**Canevif est un tableau blanc collaboratif que votre équipe héberge elle-même** : [ce que l’on y fait, en images](https://github.com/jpfroud/canevif#readme).

**Mise à jour conseillée à tous.** Elle évite des pertes de texte à plusieurs ou après une coupure, et fait marcher « Annuler » plus sûrement. **Depuis la 1.0.4, personne ne se reconnecte.** PostgreSQL ne change pas.

*In English: a self-hosted collaborative whiteboard. On Windows with Docker Desktop, paste the line below in PowerShell. The interface is in English too. [README in English](https://github.com/jpfroud/canevif/blob/1fe58579aa3d0f75423d3117e6f232dccaa339e1/README.en.md).*

## Installer, ou mettre à jour

**Sous Windows, avec Docker Desktop démarré.** Ouvrir PowerShell, coller cette ligne, puis Entrée :

```text
irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
```

Elle télécharge la dernière version, vérifie sa somme, puis reconnaît ce qui est sur ce PC :

- **Canevif y est déjà**, avec Docker ou Kubernetes, à un ou plusieurs pods : elle le met à jour. Comptes, tableaux, liens visiteurs et réglages sont gardés depuis `aa058e7`, `4b48470` et `17b1daa` ;
- **il n’y est pas** : elle demande comment l’installer. Pour Kubernetes, l’activer d’abord dans les réglages de Docker Desktop.

**Sous Linux, ou sur OpenShift**, et pour chaque commande pas à pas : le [guide d’installation](https://github.com/jpfroud/canevif/releases/download/v1.0.5/GUIDE.md).

**Pour revenir** à la version d’avant : la commande de votre installation suivie de `-Retour`, dans le dossier `Canevif\canevif-1.0.5`. Vos données d’aujourd’hui sont gardées.

## À savoir avant de mettre à jour

- **Depuis la 1.0.3 ou avant, en HTTPS, chacun se reconnecte une fois**, avec le même compte ; deux au plus à plusieurs pods. **Depuis la 1.0.4, non.** Ce qui a été fait pendant l’arrêt s’enregistre ensuite, sauf si une autre personne a changé la même chose : la page le dit.
- **Une étape s’ajoute à la base**, pendant le service. Le retour à la version d’avant reste possible.
- **Restaurer une sauvegarde ferme les accès qu’elle contient** : sessions, liens visiteurs, jetons, intégrations et invitations. La commande l’annonce avant. Prévoir de recréer les liens utiles. `-Retour`, lui, garde les liens et les jetons.
- **Depuis la 1.0.0 et les suivantes**, `-MettreAJour` marche aussi, dans le dossier de votre version, par exemple `Canevif\canevif-1.0.4`. Depuis une version d’avant, prendre la ligne ci-dessus.
- **Le dépôt a changé de nom** : `jpfroud/canevif`. Les versions 1.0.0 à 1.0.2 cherchent encore l’ancien, et GitHub les redirige. Vu le 28 décembre 2026 [sur un vrai Windows](https://github.com/jpfroud/canevif/actions/runs/52250633130) : liste des versions lue, fichier téléchargé, rien d’installé. Si la mise à jour s’arrête, rien n’a changé chez vous : prendre la ligne ci-dessus.
- **Un court arrêt** : 15 à 25 secondes avec Docker, 7 à 30 secondes à un pod. À plusieurs pods, le service continue.
- **Il faut un processeur récent** : Intel Core depuis 2013, AMD depuis 2015 (x86-64-v3, avec AVX2). Le script le vérifie avant d’arrêter la version en place.
- **Ne jamais supprimer** les volumes Docker `canevif-app_…`, ni l’espace Kubernetes `canevif` ou `canevif-pods` : vos données y sont.

## Changé depuis la 1.0.4

- **Votre texte et ceux des autres** : objet verrouillé, supprimé ou changé pendant que vous écrivez, coupure, second onglet, mode privé : le texte revient ou se réunit, au lieu de se perdre.
- **Annuler et rétablir** : un geste arrêté par un verrou ou par une autre personne ne bloque plus les précédents.
- **Flèches** : plus de crochet entre objets proches ; l’aller et le retour s’écartent.
- **Tableaux de cellules** : taper dans une ligne ou une colonne neuve, coller une plage et travailler à deux sans erreur.
- **Ateliers** : une coupure brève n’arrête plus la présentation ; vote, minuteur et mode privé reprennent où ils en étaient.
- **Téléphone et clavier** : pincer agrandit partout, et le clavier reste où vous étiez.
- **Grands tableaux** : importer ou dupliquer ne fait plus attendre les autres.
- **Installation** : `-Restaurer` sous Windows, un script de mise à jour sous Linux, et des arrêts qui disent quoi faire.

[Toutes les nouveautés](https://github.com/jpfroud/canevif/blob/1fe58579aa3d0f75423d3117e6f232dccaa339e1/CHANGELOG.md)

## Limites connues

- **Avant un usage réel, une personne doit relire la sécurité** et accepter les [risques qui restent](https://github.com/jpfroud/canevif/blob/1fe58579aa3d0f75423d3117e6f232dccaa339e1/docs/security/threat-model.md). Les relectures faites jusqu’ici l’ont été par des agents d’IA.
- **Une faille connue, haute, sans correctif** : CVE-2026-146838, dans la bibliothèque C de l’image. Les fichiers où elle se trouve sont retirés. Le propriétaire du projet l’accepte pour les versions 1.0.x, jusqu’au 24 mars 2027.
- **Le système de l’image de PostgreSQL**, CentOS Stream 10, garde 17 failles, 16 hautes et une critique (CVE-2026-144304), que son éditeur n’a pas encore corrigées. Un agent les a lues une par une, sans trouver de chemin à travers Canevif. Le propriétaire du projet les accepte pour les versions 1.0.x, jusqu’au 24 mars 2027 ou dès qu’une image corrigée existe. La base n’est pas ouverte hors de Docker ou du cluster ; sur Kubernetes, vérifier que vos règles réseau sont appliquées.
- **Une faille de plus dans cette image de PostgreSQL**, CVE-2026-155333, haute, dans `vim`, sans correctif. Le fichier fautif n’y est pas. Le propriétaire du projet l’accepte aux mêmes conditions.
- **110 visiteurs qui écrivent tous en même temps** : le serveur peut s’arrêter un instant, 0,4 seconde au plus mesurée avec la 1.0.4. Rien ne se perd.
- **Texte mis en forme que quelqu’un d’autre vient de changer** : le vôtre reste affiché, avec un message. Le copier avant de fermer.
- **Firefox, X tenu sur un objet choisi** : l’agrandissement peut disparaître aussitôt. Bouger un peu la souris sans lâcher X.
- **Fond d’un texte** : absent des versions de tableau enregistrées avant la 1.0.5, et d’un texte supprimé puis rendu. Une version plus ancienne de Canevif refuse une archive JSON qui en contient.
- **Kubernetes à un pod, au moment d’un arrêt ou d’une mise à jour** : une demande déjà partie peut rester sans réponse une à deux minutes. Pareil avec la 1.0.4. Recharger la page.
- **Commentaires résolus** : un vieux fil jamais ouvert peut paraître « Non lu » une fois après la mise à jour.
- **« Tout sélectionner » dans la recherche** laisse de côté les idées d’une branche repliée, que le nombre annoncé compte.
- **Jamais essayé** : un vrai OpenShift, un cluster de plusieurs vraies machines, un vrai Safari, un vrai téléphone, un lecteur d’écran, un vrai fournisseur d’identité, un vrai modèle d’IA. Cette version n’a pas été essayée sur un vrai Docker Desktop.
- **Appels de groupe** : avec un seul pod. **Courriels** : aucun n’est envoyé. **Virus** : les fichiers déposés ne sont pas analysés.
- **Les liens visiteurs sont permis par défaut.** Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.

Le guide donne les défauts connus et la taille d’installation mesurée.

## Vérifications

- **Parcours automatiques** dans le navigateur : 3 492 réussis avec Chromium, 3 449 avec Firefox, 3 453 avec WebKit. [Passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52414734045), verte au premier essai.
- **Essais du serveur**, sur un vrai PostgreSQL : 4 191 réussis. Cinq écarts attendus : ils demandent ce que PostgreSQL n’a pas.
- **Mise à jour depuis la 1.0.4**, avec son vrai ZIP, puis retour, puis nouvelle mise à jour : réussie avec Docker, un pod et plusieurs pods sur trois nœuds simulés. Jetons et liens visiteurs marchent encore. **Depuis la 1.0.3 et la 1.0.0** : réussie aussi, sur un état du code un peu plus ancien.
- **À plusieurs pods, aucune demande refusée** pendant la mise à jour et le retour : 0,3 seconde d’attente au plus.
- **Une copie de 6 000 objets coupée net, puis le retour** : rien ne reste à moitié dans la version d’avant.
- **Pages et serveurs de deux versions** : une page de la 1.0.4 devant un serveur 1.0.5, l’inverse, et un pod de chaque. Rien de perdu.
- **À plusieurs, réseau malmené** : 13 parties avec lenteurs, coupures, serveurs figés ou arrêtés, sur un état du code un peu plus ancien. Aucune écriture perdue ni doublée.
- **120 personnes qui écrivent ensemble** sur 5 000 objets : 95 % des écritures confirmées en 139 millisecondes, 140 avec la 1.0.4.
- **Relectures** par des agents d’IA, lot par lot, puis de l’ensemble. Tous les défauts bloquants ou importants trouvés sont corrigés. Les toutes dernières corrections, sur le clavier, n’ont pas été relues.
- **Ces essais ont été faits sous Linux**, avec PowerShell 7 et un Kubernetes jetable. Un serveur local y tient la place de GitHub. Sous un vrai Windows, PowerShell 5.1 et 7, les scripts sont joués avec Docker et Kubernetes imités.
- **Image** : seule alerte haute ou critique, CVE-2026-146838 ; aucun secret ; aucune faille de Node.js connue d’OSV au 29 décembre 2026.

## Fichiers

| Fichier | Contenu |
|---|---|
| `canevif-1.0.5.zip` | L’image Linux x86-64, les scripts Windows, les fichiers Compose et Kubernetes, le guide, la licence et celles des composants |
| `installer.ps1` | Le script que lit la ligne à coller |
| `GUIDE.md` | Installer, mettre à jour, revenir, défauts connus |
| `SBOM-CANEVIF.cdx.json` | Les composants de l’image, au format CycloneDX |
| `SHA256SUMS.txt` | Les sommes SHA-256 des quatre autres |

Vérifier soi-même, dans le dossier des fichiers : `sha256sum --strict -c SHA256SUMS.txt`.

[Licence](https://github.com/jpfroud/canevif/blob/1fe58579aa3d0f75423d3117e6f232dccaa339e1/LICENSE) · [Composants tiers](https://github.com/jpfroud/canevif/blob/1fe58579aa3d0f75423d3117e6f232dccaa339e1/THIRD-PARTY-NOTICES.txt) · [Signaler une faille](https://github.com/jpfroud/canevif/blob/1fe58579aa3d0f75423d3117e6f232dccaa339e1/SECURITY.md)

Commit 1fe58579aa3d0f75423d3117e6f232dccaa339e1
