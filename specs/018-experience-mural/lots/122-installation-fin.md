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
- Vrai cluster : joué avec la partie B, ci-dessous.
- **Pas joué** : Windows PowerShell 5.1 (la CI joue la suite avec un docker imité), Docker Desktop, OpenShift.

## A. Reste

- Le verrou de `canevif.ps1` vaut pour une session Windows. Le même compte ouvert deux fois, en bureau à distance par exemple, en a deux.
- Une fenêtre fermée en pleine opération laisse son archive dans le volume des sauvegardes. Elle ne gêne pas et prend de la place.
- Chaque `-Restaurer` garde l’ancienne base à côté : prévoir la place, ou l’effacer une fois la restauration vérifiée.

## B. Résultat, pour la 1.0.6

Poussé pour la 1.0.6, après la publication de la 1.0.5.

- **J55** : une personne retirée d’un espace qu’elle administrait pouvait y revenir avec l’invitation d’un autre, 24 heures au plus ; ouvrir une invitation d’espace sans la consommer n’est plus possible que pour la sienne ([détail](../../../docs/security/corrigees.md)). Un message dit au propriétaire que son lien n’a pas servi.
- **J67** : après une connexion d’entreprise manuelle, la personne revient à son invitation et confirme. Le serveur marque ce retour (`/?oidc=signed`) ; une arrivée ordinaire oublie toujours l’invitation gardée.
- **J70** : jeton d’annuaire expiré écrit au journal, au démarrage puis une fois par jour au premier refus.
- **J38** : réglages faux dits en français et nommés, sans trace de programme (connexion d’entreprise, annuaire, transcription, base, options HTTPS).
- **J72**, **J40**, **J46**, **J47** : textes et guides. **J74** : essayé sur trois nœuds k3s à stockage commun. Un pod de Canevif perdu avec son nœud : 45 s. PostgreSQL perdu avec le sien : pas de reprise seule, puis 20 à 25 s après le geste du guide ; 181 écritures confirmées, 181 retrouvées.
- **J36** : la fenêtre des jetons dit au propriétaire qu’il faut HTTPS, et avec quels réglages.
- **J53** : « Le serveur n’a plus de place », y compris quand PostgreSQL tombe ensuite.
- **J68** : le relais n’est **pas** relancé. Il garde la clé qui a signé les entrées d’hier : une personne retirée pourrait revenir. Le journal dit que les appels manquent et quel pod remplacer, ou quel réglage corriger.
- **J48** : dans le ZIP, un lien vers un document absent mène à GitHub (`scripts/agent/liens-paquet.mjs`).
- **Images** : `canevif-kubernetes.ps1` efface celle qui sort du retour, elle seule, sans forcer, et pas si une autre installation la nomme.
- Contrôles : essais serveur touchés sur PostgreSQL, disque plein compris ; `invitation-after-sign-in` sous les trois moteurs ; `identity-tls` sous Chromium après la dernière adresse corrigée, les deux autres avant ; écrans vus à 1440 et 390 px ; suite Kubernetes imitée. Suites entières : non jouées.
- Avant l’envoi, sur la branche fusionnée et l’image construite d’elle, avec les ZIP publiés, sur k3s : 1.0.4 → 1.0.5 → 1.0.6 → `-Retour` → 1.0.6 à un pod ; 1.0.5 → 1.0.6 → `-Retour` à plusieurs pods. Contenu identique à chaque étape ; l’image de la 1.0.4 effacée, celle de la 1.0.5 gardée.
- `canevif-kubernetes.ps1` sur un vrai cluster k3s, un pod : 1.0.4 → branche → `-Retour` → branche, contenu identique. Volume dont l’effacement est demandé : `-Desinstaller` et la mise à jour s’arrêtent, la base reste entière, et les deux commandes de secours affichées sortent bien l’archive.
- Deux relectures de sécurité neuves : aucun bloquant ; tout ce qu’elles ont relevé est corrigé. Les dernières corrections n’ont pas été relues. Sans essai propre : l’avis effacé à la déconnexion, la ligne tue pendant un arrêt voulu, les messages de réglage des appels.

## Vrai cluster de trois nœuds dans ce conteneur

`scripts/agent/essais/cluster-k3s.sh creer <dossier> canevif:<version>…`, puis `export KUBECONFIG=<dossier>/kubeconfig` ; `retirer <dossier>` à la fin. Prêt en 40 secondes environ. kind n’y démarre pas : la machine n’a que cgroup v1 et refuse la priorité mémoire négative que Kubernetes donne à ses pods. Le script place donc un petit relais devant `runc`. Il redonne aussi à l’image de PostgreSQL son nom par empreinte, perdu à l’import.

- Contexte nommé `docker-desktop` : `canevif-kubernetes.ps1` l’accepte. Il ne sait pas ouvrir le port sur la machine : passer par l’adresse de `k3s-a` et le `nodePort`, en-tête `Host: localhost:<port>`.
- Nœud perdu : `docker pause k3s-c`, ou `docker kill k3s-b`. Pour que PostgreSQL puisse changer de nœud, rendre la classe `partage` courante avant d’installer.
- Pas la même chose qu’un vrai Docker Desktop, ni qu’OpenShift. `kubectl logs` d’un pod sur un autre nœud a répondu une fois « 502 » ; la sauvegarde, elle, était faite.

## Reste, à décider

- **Modèle de menaces** (`TM-060`, `TM-063`) : à approuver par une personne.

## Décisions prises en autonomie

- **J68, relais non relancé** : la sécurité d’abord. Choix accepté par la session parente, 28 décembre 2026.
- **Le Docker se reconnaît à son identifiant**, pas au nom du contexte : deux noms peuvent mener au même. Retour en arrière : `Verifier-Moteur`, dans `canevif.ps1`.
- **« 0 » jour n’efface rien** : beaucoup d’outils l’emploient pour « sans limite ».
- **La clé des liens visiteurs se copie avec la base**, à part et en lieu sûr ; seule une copie confiée à quelqu’un d’autre part sans elle.
