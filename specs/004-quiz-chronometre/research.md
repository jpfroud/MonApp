# Recherche technique de la manche de quiz chronométrée

Version étudiée 2e3aeff. L’image de retour immédiat correspond à q1008b. T273, au commit 45dedd5, est la deuxième borne de la recette de compatibilité.

## Ancrage de la durée

**Décision proposée** — Ajouter une durée entière nullable à la manche liée au cadre. Lire l’ouverture déjà enregistrée dans l’activité et en déduire une seule échéance. Attacher l’identifiant d’activité et la durée dans le savepoint de l’ouverture. Une manche sans durée garde les réponses illimitées jusqu’à la clôture.

**Justification** — Le rattachement et le contrôle de génération se trouvent dans [presentation-quiz.mjs](../../server/presentation-quiz.mjs). L’heure d’ouverture et la révision du bulletin existent dans [activities.mjs](../../server/activities.mjs). Une archive peut supprimer la question active sans réutiliser son identifiant. Le rattachement et la durée restent associés à la manche, ce qui conserve la comparaison de la demande d’ouverture. Le reçu existant contrôle la question canonique et le premier animateur.

**Autres approches examinées** — Le minuteur d’atelier est unique au tableau, réutilisable et extensible. Utiliser cet état couplerait deux fonctionnalités et fragiliserait les rejeux par cadre. Ajouter la durée à la question commune modifierait le réglage lu par les activités et l’empreinte des anciennes ouvertures. Aucun de ces points n’est nécessaire au modèle de ce lot.

## Heure de décision et protections interversions

**Décision proposée** — Effectuer les validations temporelles dans la file et le savepoint existants. Ajouter au schéma des gardes SQLite étroites pour les écritures de réponse et l’inscription du classement. Leur horloge de secours est une fonction SQLite intégrée et autonome. Elle reste disponible lorsque la version qui ignore le nouveau réglage rouvre le volume. Normaliser l’horloge SQLite subsec en millisecondes en arrondissant le produit secondes × 1 000 à l’entier le plus proche. Cette conversion évite une perte d’une milliseconde par troncature d’un résultat flottant.

| Image | Chemin encore capable d’écrire sans garde |
|---|---|
| q1008b | L’écriture membre dans le point HTTP des activités et l’écriture invitée dans le point de participation rejoignent toutes deux la fonction de réponse. L’inscription au classement peut créer une ligne tant que la question est ouverte. |
| T273 | Les membres et les invités admissibles des tableaux personnels répondent par les mêmes routes génériques. La route de classement n’existe pas et les codes d’organisation y sont refusés. |

Les deux anciennes versions fondent l’arrêt sur la clôture enregistrée, effective seulement après calcul de l’agrégat. Les routes et la garde actuelle figurent dans [index.mjs](../../server/index.mjs), [activities.mjs](../../server/activities.mjs) et [activity-audience.mjs](../../server/activity-audience.mjs). La file possède un savepoint par écriture. [Transaction et file](../../server/store.mjs)

Une précondition de retour qui clôt chaque manche peut préparer un retour planifié, mais la version la plus récente peut être indisponible lors d’un incident. L’écriture d’un agrégat de secours par un second programme duplique la clôture et le traitement des invités. La garde de stockage protège le volume déjà migré dans les deux cas. Elle peut laisser l’ancienne interface afficher l’ancienne présentation et l’ancien serveur renvoyer une erreur générique. La preuve attendue porte sur le bulletin inchangé et la conservation des résultats. Le nouveau serveur rend l’erreur métier prévue.

**Points à éprouver** — Confirmer que les deux anciens amorçages conservent les gardes sur un volume déjà mis à jour. La migration historique des sondages reconnaît le schéma par la présence du type poll et ne reconstruit les tables que lorsque ce type manque. Le prochain essai vérifie ce chemin réel. La contre-lecture indépendante a confirmé le contrôle de closed_at et les routes encore accessibles dans chacune des images. [Migration des sondages](../../server/activity-poll-migration.mjs)

Le poste propose un Node 23 dans le PATH et un Node 24.22.3 fourni par le runtime Codex. Un SELECT sur le second a confirmé SQLite 3.54.1 et le retour numérique de unixepoch avec subsec. Cela confirme la disponibilité de la fonction sur ce poste. Les deux images de secours doivent encore être exercées avec leurs propres runtimes.

## Clôture et calcul des scores

**Décision proposée** — Distinguer l’expiration de la clôture. L’expiration ferme les contributions. La clôture explicite calcule les résultats et satisfait le prérequis de publication du classement. Aucun travail de clôture n’est déclenché par une lecture ou un minuteur d’arrière-plan.

**Justification** — L’agrégat utilise la dernière réponse confirmée de chaque personne et la publication classe les manches clôturées. L’expiration sans écriture évite une nouvelle concurrence avec la publication et garde la solution hors des réponses tant que l’animateur n’a pas clôturé. Les tableaux continuent à utiliser le travailleur existant pour classer les résultats. [Publication](../../server/presentation-quiz-publication-store.mjs)

**Autres approches examinées** — Fermer automatiquement les réponses et publier la solution à l’échéance changerait le choix de révélation. Fermer automatiquement sans publier créerait un état de stockage supplémentaire. Le produit demande ici un arrêt des réponses suivi de la clôture existante.

## Affichage et preuve d’identité

**Décision proposée** — Ajouter la limite et l’heure du serveur aux réponses autorisées de la manche chronométrée. Le composant partagé calcule le temps restant avec une observation monotone, comme le minuteur existant. Les rafraîchissements au retour en ligne et au retour au premier plan restent ceux du panneau. L’expiration textuelle apparaît une fois pour un panneau ouvert et n’emporte pas le focus.

**Justification** — Les formulaires d’atelier et de participation utilisent OpenActivity. Le panneau de présentation réemploie le même formulaire avec une commande d’ouverture différente. Le compte épinglé, le contexte de présentation et l’invitation HTTPS conservent leurs validations courantes. [Formulaires](../../src/Activities.tsx) · [Panneau de présentation](../../src/PresentationQuiz.tsx) · [Observation monotone](../../src/Workshop.tsx)

**Autres approches examinées** — Un minuteur déclenché uniquement par le navigateur pourrait prolonger les droits lors d’une coupure. De nouvelles trames à chaque seconde augmenteraient la charge sur le tableau sans améliorer le contrôle de l’heure de décision. Le présent lot conserve les requêtes habituelles et met à jour le texte localement.

## Recette du poste

La fixture HTTPS et OIDC versionnée prévoit une autorité de test et un certificat court pour localhost. Les parcours portent sur des identités et des tableaux synthétiques. Le guide fixe les chemins temporaires Windows en ASCII, le Node 24 et le port libre. Les certificats et leurs clés restent locaux. [Fixture HTTPS](../../tests/support/new-oidc-test-cert.ps1) · [Matrice CI](../../.github/workflows/product.yml)
