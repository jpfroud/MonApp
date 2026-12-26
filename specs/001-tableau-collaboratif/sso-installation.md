# Configurer le SSO de Canevif sur Docker et OpenShift

La demande d’installation avec le fournisseur d’identité de l’organisation s’appuie sur le client OpenID Connect déjà livré. Fournisseur et organisation cibles inconnus. Le lot offre un mode facultatif par installation et conserve le mode obligatoire par organisation pour une base préalablement préparée. La liaison au compte existant, la validation de la session et les droits des tableaux restent identiques. Aucun secret réel ni déploiement sur un cluster. La validation auprès du fournisseur cible reste à effectuer par l’organisation.

## Plan après revue technique

- **SO1** Serveur et préparation hors ligne utilisent `oidcOptions`. Accepter un fichier local par `CANEVIF_OIDC_CLIENT_SECRET_FILE` exclusif de la variable historique. Ouvrir une fois un fichier ordinaire, vérifier sa taille, lire au plus 4 096 octets, tolérer une terminaison LF ou CRLF, refuser les valeurs ambiguës, vides ou illisibles avant ouverture de la base. Accepter le montage projeté par Kubernetes. Le diagnostic ne divulgue ni contenu ni chemin. Préserver le profil de politique et le mode sans OIDC.
- **SO2** Docker Compose propose un fichier de surcharge facultatif, avec une origine publique HTTPS, cookies sécurisés et un [secret monté](https://docs.docker.com/compose/how-tos/use-secrets/). Conserver le port en boucle locale derrière le proxy et les protections du conteneur. Le fichier du secret reste en dehors du dépôt et du contexte de build.
- **SO3** Après le rendu local OpenShift et celui des appels le cas échéant, ajouter uniquement au conteneur `canevif` l’émetteur, l’ID du client et le chemin du fichier. Monter la clé `client-secret` d’un [Secret obligatoire](https://kubernetes.io/docs/concepts/configuration/secret/#optional-secrets) en lecture seule. Pas de valeur secrète en argument, dans le manifeste ou dans un journal. Exiger une origine cohérente avec la Route HTTPS. Refuser les conflits et conserver les restrictions, la réplique unique, les sondes et le stockage. Activer le mode obligatoire seulement sur instruction explicite et registre préparé.
- **SO4** Documenter la création du client OIDC, le retour HTTPS exact, l’association de compte, la rotation par redémarrage, la politique obligatoire, le contrôle d’accès et le retour arrière. Vérifier les rendus sans déploiement, les configurations négatives et une connexion avec un fournisseur TLS synthétique. Le test de santé seul ne vaut pas preuve de connexion.

## Risques et vérifications

Les limites du client actuel, la compatibilité des secrets montés avec les UID, les certificats de l’organisation, les journaux du proxy et la préservation des restrictions d’accès sont à contrôler avant usage interne. La lecture du secret doit être limitée au processus applicatif. La suppression d’une option d’installation ne doit pas rendre accessible une base à politique active.

- [x] SO1 · Fichier, régression OIDC, préparation, droits.
- [x] SO2 et SO3 · Rendus Compose et OpenShift, avec et sans appels.
- [x] SO4 · Guide opérateur et connexion synthétique.
- [x] Relecture de sécurité indépendante.

Les deux rendus et le parcours de connexion TLS de test ont été vérifiés. La revue indépendante a conduit à retirer la construction héritée de Compose. La chaîne TLS, la politique, les groupes effectifs du volume et la rotation chez le fournisseur du site restent à qualifier. [Guide opérateur](../../docs/operations/sso-installation.md)
