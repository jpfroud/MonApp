# Lot 122 (T150) : installation, mise à jour, sauvegarde — fin

Suite du [lot 118](118-installation.md). Partie A pour la 1.0.5 : regard neuf sur tout ce qui efface, remplace, renomme ou lance une base. Partie B pour la 1.0.6 : les constats que le lot 118 avait laissés.

## A. Résultat

Aucune suite d’événements jouée n’a perdu une donnée. Six défauts trouvés, tous corrigés. Les cinq premiers ont été vus en vrai ou par un essai rouge ; `-Desinstaller` et le dernier viennent de la relecture :

| Défaut | Correction |
|---|---|
| **Élevé.** Docker réglé sur un autre contexte, qui a son propre Canevif : `-Restaurer` y remplaçait la base, et une mise à jour y arrêtait le service. L’ancienne base restait à côté, sous un autre nom | L’état note le Docker de l’installation. Ailleurs, toute commande s’arrête avant de rien toucher et dit comment revenir. Un état écrit par une version d’avant se reconnaît au dossier de la base en place |
| Une copie tronquée ou d’une autre application, ou un disque plein, laissait Canevif arrêté. La sortie de secours fermait liens et jetons pour rien | La copie est relue en entier pendant que Canevif sert encore. Après un échec, le numéro de la base dit si elle a changé : sinon, elle sert de nouveau telle quelle |
| Linux : deux mises à jour lancées ensemble travaillaient toutes les deux sur la même base | Une seule à la fois par dossier ; l’autre s’arrête |
| `CANEVIF_SAUVEGARDES_JOURS` à « 0 » ou « -1 » effaçait toutes les archives sauf trois ; deux sauvegardes de la même seconde se gênaient | Autre chose qu’un nombre de jours n’efface rien, et le dit. Chaque sauvegarde écrit sous son propre nom provisoire |
| Kubernetes : deux versions en place sans note, l’une était choisie d’office ; un volume dont l’effacement est demandé partait au premier arrêt de la base, `-Desinstaller` compris | Dans les deux cas, arrêt sans rien toucher, et la marche à suivre |
| Ctrl+C pendant la copie qui précède `-Restaurer` laissait Canevif arrêté sans le dire | Il sert de nouveau. Fenêtre tuée net : la commande suivante le dit et donne celle qui relance |

Aussi : un second essai de restauration avec `oc` ne bute plus sur le fichier `fermer.sql` du premier.

## A. Contrôles

- **Vrai Docker, vrais ZIP publiés** (sommes vérifiées), quatre moteurs séparés. 1.0.4, 1.0.3 et 1.0.0 → branche → `-Retour` → branche : empreinte de chaque table identique avant et après, jeton et lien visiteur toujours ouverts. Une copie de 6 000 objets tuée net avant le retour : invisible dans l’ancienne version.
- **Deux contextes Docker** : sept commandes et trois reprises, l’autre base intacte.
- **PowerShell tué après chaque commande docker**, puis la même commande relancée : première installation, mise à jour (21 commandes), `-Retour` (16), `-Restaurer` (27). Aucune perte.
- **Disques vraiment pleins** : volume de la base, volume des sauvegardes, disque du PC. Canevif sert encore, aucune copie trompeuse.
- Copie tronquée de moitié, de dix octets, vide, d’une autre application : refusée, contenu et liens inchangés.
- Ctrl+C à trois moments de `-Restaurer`.
- Relecture indépendante des corrections : un point bloquant, trois importants, tous corrigés ; les essais qui les touchent sont rejoués.
- `mise-a-jour-linux.sh` sur un vrai Docker. Blocs `oc` du guide : le SQL joué sur un vrai PostgreSQL ; chaque échec arrête la suite, avec un `oc` imité.
- Essais contraires ajoutés : purge par âge, restes de téléchargement, image nommée par le seul Kubernetes, blocs `oc`.
- **Pas joué** : vrai cluster (kind ne démarre pas dans ce conteneur), Windows PowerShell 5.1 (la CI joue la suite avec un docker imité), Docker Desktop, OpenShift.

## A. Reste

- Le verrou de `canevif.ps1` vaut pour une session Windows. Le même compte ouvert deux fois, en bureau à distance par exemple, en a deux.
- Une fenêtre fermée en pleine opération laisse son archive dans le volume des sauvegardes. Elle ne gêne pas et prend de la place.
- Chaque `-Restaurer` garde l’ancienne base à côté : prévoir la place, ou l’effacer une fois la restauration vérifiée.

## Décisions prises en autonomie

- **Le Docker se reconnaît à son identifiant**, pas au nom du contexte : deux noms peuvent mener au même. Retour en arrière : `Verifier-Moteur`, dans `canevif.ps1`.
- **« 0 » jour n’efface rien** : beaucoup d’outils l’emploient pour « sans limite ».
