# Plan de réalisation · Contribution visiteur

Plan du 4 décembre 2026, sur la branche `codex/canevif-archive-enrichie`. [Spécification 015](spec.md)

## Résumé et contraintes

Canevif ajoute un rôle de contribution temporaire au partage par lien. Node.js 24 et SQLite gardent l’autorité. React réutilise le canevas et le panneau de partage. Le parcours de lecture actuel conserve ses liens et sa projection. La cible de livraison est Linux sous conteneur avec Route OpenShift HTTPS. Les trois moteurs navigateur et le volume SQLite synthétique vérifient le parcours.

## Contrôle de la constitution

- Le lien et sa politique portent sur un seul tableau. Les contrôles d’admission et de transaction sont séparés des droits du compte membre. Le profil Entreprise conserve la revue de sécurité indépendante et l’approbation du déploiement partagé.
- Les écritures et leur reçu sont atomiques. Le paquet historique conserve les objets publiés. Le même volume permet de vérifier en local la sauvegarde, le retour arrière, la fermeture irréversible des autorisations retirées et le retour au binaire candidat.
- Les appareils ouvreurs, les identités de recette et les contenus de test sont synthétiques. Le journal de suivi prend un pseudonyme de session et des identifiants opaques. La phrase, le lien et le cookie restent absents des journaux.

## Incréments

| Incrément | Parcours vertical | Condition de passage |
|---|---|---|
| I1 | Lien **Peut contribuer**, tableau personnel, ouverture sans compte et post-it complet avec un membre. | Lecture et écriture temps réel projetées, création, texte, déplacement, reçu durable, retrait et isolation prouvés en HTTPS. |
| I2 | Contribution sur les objets éligibles et historique cohérent, selon le catalogue d’actions. | Une action apparaît chez l’invité quand sa projection et sa commande ont des preuves. Les conflits, verrous, générations, relations entre tableaux et formats gardent leurs propres gardes. |
| I3 | Politique d’organisation dédiée au partage anonyme des tableaux, et cycle de vie complet. | Autorisation de l’organisation et du propriétaire, classification effective, posture SSO, révocation intersessions, version précédente et restauration prouvées. |
| I4 | Qualification d’atelier mixte, sécurité et installation. | Trois moteurs, seuil global du projet à 120 éditeurs, isolation sous charge, installation OpenShift et validation de la configuration partagée. |

## Frontières et chemins

`server/visitor-links.mjs` garde la gestion propriétaire, l’admission HTTPS et la projection. Un service de contribution visiteur borné gère l’autorité, les reçus et la projection des changements sur un canal dédié. `server/store.mjs` partage les primitives de mutation de scène, avec un port de journal distinct pour l’auteur visiteur. `server/live.mjs` diffuse aux membres la révision confirmée selon les gardes existantes. `src/VisitorLinkControls.tsx` affiche le choix explicite. `src/VisitorBoard.tsx` réutilise `Canvas.tsx` avec les actions autorisées pour chaque objet et la réponse du service de contribution.

Les tests produit couvrent l’autorité durable, les courses et la projection. Les tests navigateur font créer le lien dans le dialogue puis rejoignent le tableau depuis un second contexte sans connexion membre. Le scénario de retour emploie les deux exécutables et le même volume synthétique.

Au raccord de la première écriture, extraire l’insertion au journal membre de la mutation de scène dans `writeOperation`. Réutiliser la primitive de scène pour les seules commandes dont le catalogue visiteur a validé chaque champ. La création refuse un identifiant déjà utilisé, et la mise à jour compare l’incarnation et les champs concernés. Le port de journal visiteur prend un pseudonyme créé pour la session. Le journal membre, les notifications et les routes de compte continuent de recevoir des identités membre. Tester le rejeu sous un même pseudonyme et le conflit depuis un second auteur.

## Propriétés du premier incrément

Le canal temps réel visiteur ne transmet que la scène projetée et ses changements visibles, avec relecture de l’instantané si la révision ou la projection n’est plus continue. Aucune réutilisation de trame adhésion, commentaire, historique, document privé ou activité interne. Un flux d’invalidation borné et un instantané conditionnel peuvent amorcer la projection, puis les deltas évitent une scène entière à chaque mouvement. La recette mesure la convergence et la fluidité avant validation.

Le modèle de données, la grammaire des commandes et les scénarios réversibles font foi pour l’implémentation. [Recherche](research.md) · [Données](data-model.md) · [Contrat](contracts/contribution.md) · [Recette](quickstart.md) · [Tâches](tasks.md)
