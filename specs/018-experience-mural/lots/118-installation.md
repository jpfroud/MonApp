# Lot 118 (T133) : installation, mise à jour, sauvegarde, Kubernetes

Version visée : 1.0.5. Effort `medium`. Source : les constats J1 à J80 d’une enquête sur la 1.0.2, reproduits ou relus avant correction. Quelques constats sont au lot 109.

## Résultat

- **Linux.** `scripts/mettre-a-jour.sh` relit sur le Canevif en marche ses fichiers Compose, son projet et ses variables, sauvegarde, construit, puis remplace. Il s’arrête si un réglage manque ou change. Il sert aussi au retour, et reprend une base laissée arrêtée. Une seule ligne à coller.
- **Windows, Docker.** `-Restaurer` remet une copie, clé des liens comprise (J8, J9). Copie sous un nom provisoire (J24), clé lue dans le volume (J4), base disparue jamais présentée comme pleine (J23), image d’avant effacée (J76), image qui sort du retour effacée, elle seule (J79), port pris (J1), première installation coupée (J52), réglage après un retour (J43), messages (J39, J59 à J61, J64, J78).
- **Ligne à coller et téléchargement.** J10, J11, J22, J29, J30, J77. J73 : `curl` reçoit le proxy réglé dans Windows. **Cause probable, non prouvée** : jamais essayé sur un vrai poste derrière un tel proxy.
- **Kubernetes.** J13, J14, J18, J20, J49, J56, J57, J62, J63 (pièce `base-fournie-plusieurs-pods`), J66 (`-Sauvegarder`, rattrapage), J75, J80.
- **Serveur et Compose.** J2, J9 (journal), J28, J31 (`CANEVIF_SAUVEGARDES_JOURS`), J32, J41, J44, J51, J54 ; J38 en partie.
- **Guides.** J3, J5 à J7, J12, J15 à J17, J25 à J27, J33, J37, J42, J45, J53, J58, J65, J69, J71 ; J36 et J68 expliqués, pas corrigés dans l’application.

## Reste

- **À prendre d’abord** : J55 (un membre qui ouvre un lien d’invitation le consomme), J67 (invitation perdue après une connexion d’entreprise manuelle), J70 (à voir avec la session parente).
- Écrans : J36 (fenêtre des jetons sans HTTPS), J53 (« le serveur n’a plus de place »). J68 : relancer le relais d’appels. J38 : autres messages de démarrage. J74 : durée d’un nœud perdu.
- Cosmétiques : J40, J46, J47, J48, J72. J79 : même ménage dans `canevif-kubernetes.ps1`.

## Contrôles

- Suites Windows (Docker et Kubernetes imités) sous PowerShell 7 ; surcouches Kubernetes rendues par `kubectl` ; essais serveur touchés sur un vrai PostgreSQL ; types.
- Vrai Docker : `scripts/agent/essais/mise-a-jour-linux.sh` ; `canevif.ps1` de la 1.0.1 à cette version, image d’avant effacée, port pris, installation coupée, copie puis remise ; blocs de restauration du guide joués deux fois.
- **Pas joué** : Windows PowerShell 5.1, Docker Desktop, OpenShift, `tests/kubernetes/api.sh` et tout vrai cluster (la CI les joue en partie), SSO réel avec le script Linux, suites entières.
- Relecture de sécurité indépendante : un point bloquant, cinq importants, quatre mineurs ; tous corrigés. Seconde relecture, limitée au bloquant et aux importants : sept autres défauts, dont deux élevés, et des messages ; tous corrigés, chacun des principaux avec son essai contraire. Troisième relecture, neuve, sur les seules actions qui effacent, remplacent ou lancent une base : un défaut élevé, six moyens, trois faibles, corrigés, le plus souvent en retirant un automatisme. Ces dernières corrections sont couvertes par des essais, pas par une quatrième relecture.
- Reste à essayer : deux vrais contextes Docker, Ctrl+C sous Windows PowerShell 5.1. Sans essai contraire propre : la purge par âge de `sauvegarder.sh`, les restes de téléchargement, l’image que seule l’installation Kubernetes nomme, les blocs `oc` des mises à jour.

## Décisions prises en autonomie

- **`CANEVIF_SAUVEGARDES_JOURS` vide par défaut** : aucune archive ne s’efface sans que la personne l’ait demandé. Autre option : trente jours d’office.
- **Certificat fourni expiré : averti, pas refusé.** Un refus couperait le service au premier redémarrage. Retour en arrière : `givenPair`, dans `server/https.mjs`.
- **Aucun script n’efface de lui-même le volume d’une base en service.** Base disparue, base jamais finie, deux bases sans indication : arrêt, et la commande à taper. L’effacement des volumes de l’ancien nom garde ses contrôles et son mot à taper.
- **Le contexte Docker est fixé au départ de chaque script**, sauf si `DOCKER_HOST` est posé.
- **Version Linux choisie par étiquette**, pas par branche : la même ligne marche après un retour.
