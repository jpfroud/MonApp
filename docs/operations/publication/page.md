**Canevif est un tableau blanc collaboratif que votre équipe héberge elle-même** : [ce que l’on y fait, en images](https://github.com/jpfroud/canevif#readme).

**Mise à jour conseillée à tous.** Un croquis, un texte de cellule ou le travail d’une autre personne ne se perd plus. PostgreSQL ne change pas.

*In English: a self-hosted collaborative whiteboard. On Windows with Docker Desktop, paste the line below in PowerShell. The interface is in English too. [README in English](https://github.com/jpfroud/canevif/blob/46bd670ccdc3c13b269df05910bb5246afe964d1/README.en.md).*

## Installer, ou mettre à jour

**Sous Windows, avec Docker Desktop démarré.** Ouvrir PowerShell, coller cette ligne, puis Entrée :

```text
irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
```

Elle télécharge la dernière version, vérifie sa somme, puis reconnaît ce qui est sur ce PC :

- **Canevif y est déjà**, avec Docker ou Kubernetes, à un ou plusieurs pods : elle le met à jour. Comptes, tableaux, liens visiteurs et réglages sont gardés depuis `aa058e7`, `4b48470` et `17b1daa` ;
- **il n’y est pas** : elle demande comment l’installer. Pour Kubernetes, l’activer d’abord dans les réglages de Docker Desktop.

**Sous Linux, ou sur OpenShift**, et pour chaque commande pas à pas : le [guide d’installation](https://github.com/jpfroud/canevif/releases/download/v1.0.3/GUIDE.md).

**Pour revenir** à la version d’avant : la commande de votre installation suivie de `-Retour`, dans le dossier `Canevif\canevif-1.0.3`. Vos données d’aujourd’hui sont gardées.

## À savoir avant de mettre à jour

- **Depuis la 1.0.0, la 1.0.1 ou la 1.0.2**, `-MettreAJour` marche aussi, dans le dossier de votre version, par exemple `Canevif\canevif-1.0.2`. Depuis une version d’avant, prendre la ligne ci-dessus.
- **Le dépôt a changé de nom** : `jpfroud/canevif`. Les versions 1.0.0 à 1.0.2 cherchent encore l’ancien, et GitHub les redirige. Vu le 28 décembre 2026 [sur un vrai Windows](https://github.com/jpfroud/canevif/actions/runs/52250633130), sous l’ancien nom : liste des versions lue, fichier téléchargé, rien d’installé. Si la mise à jour s’arrête, rien n’a changé chez vous : prendre la ligne ci-dessus.
- **Un court arrêt** : environ 15 secondes avec Docker, 7 à 25 secondes à un pod. À plusieurs pods, le service continue.
- **Il faut un processeur récent** : Intel Core depuis 2013, AMD depuis 2015 (x86-64-v3, avec AVX2). Le script le vérifie avant d’arrêter la version en place.
- **Ne jamais supprimer** les volumes Docker `canevif-app_…`, ni l’espace Kubernetes `canevif` ou `canevif-pods` : vos données y sont.

## Corrigé depuis la 1.0.2

- **Croquis** : si le mode privé commence, si la liaison tombe ou si le post-it change, vos traits ne se perdent plus. La page les garde, et propose de les poser.
- **À plusieurs** : annuler ou rétablir n’efface plus ce qu’une autre personne a changé depuis, et la page le dit.
- **Tableau de cellules** : plusieurs cellules refusées à la suite, même après avoir fermé la page hors ligne, reviennent toutes, à copier.
- **Champ fermé par quelqu’un d’autre** pendant que vous écrivez, par exemple par « Faire suivre » : la suite de votre frappe n’agit plus sur le tableau.
- **Fin du mode privé** : la phrase, le dessin, l’image ou le CSV en cours vous reviennent, au lieu de partir sur le tableau commun.
- **Mode privé sans auteurs** : un texte ou un croquis repris au début de la manche n’en montre plus l’auteur par sa couleur ou sa place.
- **Date d’une carte tapée au clavier** : elle s’enregistre entière.
- **Serveur** : une page qui ne lit plus ses réponses ne garde plus de mémoire.

[Toutes les nouveautés](https://github.com/jpfroud/canevif/blob/46bd670ccdc3c13b269df05910bb5246afe964d1/CHANGELOG.md)

## Limites connues

- **Avant un usage réel, une personne doit relire la sécurité** et accepter les [risques qui restent](https://github.com/jpfroud/canevif/blob/46bd670ccdc3c13b269df05910bb5246afe964d1/docs/security/threat-model.md). Les relectures faites jusqu’ici l’ont été par des agents d’IA.
- **Une faille connue, haute, sans correctif** : CVE-2026-146838, dans la bibliothèque C de l’image. Les fichiers où elle se trouve sont retirés. Le propriétaire du projet l’accepte pour les versions 1.0.x, jusqu’au 24 mars 2027.
- **Le système de l’image de PostgreSQL**, CentOS Stream 10, garde 17 failles, 16 hautes et une critique (CVE-2026-144304), que son éditeur n’a pas encore corrigées. Un agent les a lues une par une, sans trouver de chemin à travers Canevif. Le propriétaire du projet les accepte pour les versions 1.0.x, jusqu’au 24 mars 2027 ou dès qu’une image corrigée existe. La base n’est pas ouverte hors de Docker ou du cluster ; sur Kubernetes, vérifier que vos règles réseau sont appliquées.
- **Une faille de plus dans cette image de PostgreSQL**, CVE-2026-155333, haute, dans `vim`, sans correctif. Le fichier fautif n’y est pas. Le propriétaire du projet l’accepte aux mêmes conditions.
- **Suppression faite hors ligne** : au retour, elle s’applique, même si une autre personne a changé l’objet entre-temps. L’annuler tout de suite le ramène.
- **Firefox, X tenu sur un objet choisi** : l’agrandissement peut disparaître aussitôt. Bouger un peu la souris sans lâcher X.
- **Fond d’un texte** : absent d’une version enregistrée du tableau et de l’archive JSON.
- **Jamais essayé** : un vrai OpenShift, un cluster à plusieurs nœuds, un vrai Safari, un vrai téléphone, un lecteur d’écran, un vrai fournisseur d’identité, un vrai modèle d’IA. Cette version n’a pas été essayée sur un vrai Docker Desktop.
- **Appels de groupe** : avec un seul pod. **Courriels** : aucun n’est envoyé. **Virus** : les fichiers déposés ne sont pas analysés.
- **Les liens visiteurs sont permis par défaut.** Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.

Le guide donne les défauts connus et la taille d’installation mesurée.

## Vérifications

- **Parcours automatiques** dans le navigateur : 3 084 réussis avec Chromium, 3 044 avec Firefox, 3 046 avec WebKit, sans échec. [Passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52205603294).
- **Essais du serveur**, sur un vrai PostgreSQL : 4 001 réussis. Cinq écarts attendus : ils demandent ce que PostgreSQL n’a pas.
- **Mise à jour depuis la 1.0.2**, avec son vrai ZIP, par la ligne ci-dessus et par `-MettreAJour`, puis retour, puis nouvelle mise à jour : réussie avec Docker, Kubernetes à un pod et à plusieurs. Jetons et liens visiteurs marchent encore. Tables comparées à chaque passage : 228 sur Kubernetes, 211 avec Docker Compose seul, toutes identiques.
- **Depuis la 1.0.0**, avec Docker : données gardées, retour possible.
- **À plusieurs pods, aucune demande refusée** pendant la mise à jour : 1 191 lectures et 241 écritures, 0,2 seconde d’attente au plus.
- **À plusieurs, réseau malmené** : 24 parties à trois pages et deux pods, avec lenteurs, coupures, serveurs figés ou arrêtés. Aucune écriture confirmée perdue ni doublée.
- **Gestes au hasard** : 60 parcours de 60 gestes avec Chromium, et 14 suites de croquis à deux. Le seul défaut trouvé, un trait perdu, est corrigé et rejoué. Aucune page figée, aucun plantage.
- **Trois relectures neuves du code, puis deux des corrections**, par des agents d’IA : un défaut bloquant et une vingtaine d’importants trouvés. Corrigés, sauf ceux écrits dans les limites ou dans la fiche de cette version.
- **Ces essais ont été faits sous Linux**, avec PowerShell 7 et un Kubernetes jetable. Un serveur local y tient la place de GitHub, ancien nom et redirection compris. Sous un vrai Windows, PowerShell 5.1 et 7, les scripts sont joués avec Docker et Kubernetes imités.
- **Image** : seule alerte haute ou critique, CVE-2026-146838 ; aucun secret ; aucune faille de Node.js connue d’OSV au 28 décembre 2026.

## Fichiers

| Fichier | Contenu |
|---|---|
| `canevif-1.0.3.zip` | L’image Linux x86-64, les scripts Windows, les fichiers Compose et Kubernetes, le guide, la licence et celles des composants |
| `installer.ps1` | Le script que lit la ligne à coller |
| `GUIDE.md` | Installer, mettre à jour, revenir, défauts connus |
| `SBOM-CANEVIF.cdx.json` | Les composants de l’image, au format CycloneDX |
| `SHA256SUMS.txt` | Les sommes SHA-256 des quatre autres |

Vérifier soi-même, dans le dossier des fichiers : `sha256sum --strict -c SHA256SUMS.txt`.

[Licence](https://github.com/jpfroud/canevif/blob/46bd670ccdc3c13b269df05910bb5246afe964d1/LICENSE) · [Composants tiers](https://github.com/jpfroud/canevif/blob/46bd670ccdc3c13b269df05910bb5246afe964d1/THIRD-PARTY-NOTICES.txt) · [Signaler une faille](https://github.com/jpfroud/canevif/blob/46bd670ccdc3c13b269df05910bb5246afe964d1/SECURITY.md)

Commit 46bd670ccdc3c13b269df05910bb5246afe964d1
