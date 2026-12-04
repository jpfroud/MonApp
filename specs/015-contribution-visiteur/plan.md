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

## Convergence des ateliers mixtes

Le pilote à 80 membres et 40 invités acquitte les 1 200 écritures, puis atteint la limite de lecture des invités avant convergence. Le flux de changements négocié doit maintenir la lecture initiale autorisée et utiliser le canal déjà ouvert pour transmettre les révisions suivantes. Le serveur compare le repère du client à sa visite et vérifie l’accès avec la décision courante avant chaque lot. Les objets et formats transmis passent par le filtrage de l’instantané, avec permissions et historique prévus pour la visite. La scène reconstruite doit respecter le plafond cumulé du tableau, y compris les styles enrichis. Une révocation arrête le flux et invalide tout repère de reprise. [Mesure du palier 120](../../.local/015-t011-atelier-mixte-9834ba2-target-transport-frais.json)

Le canal garde un lot borné et un ordre de révision vérifiable. Une discontinuité, une projection modifiée ou un client en retard déclenche un nouvel instantané avec temporisation bornée. Un client historique conserve son comportement. Mesurer séparément la publication du membre, l’acquittement de l’invité et l’application réelle du changement distant. Rejouer les paliers 32 et 120 avec les mêmes plafonds, puis vérifier l’édition dans les navigateurs et la reprise sur l’installation partagée.

## Gestes sur un post-it partagé

La palette du post-it sélectionné se place au-dessus de la note et reprend les mêmes nuances côté membre et invité. La prévisualisation suit la file locale. La confirmation, l’annulation et le rétablissement suivent la révision du tableau. Les deux champs possibles du fond et le texte enrichi conservent leurs propres invariants. [Personnalisation des post-it dans Mural](https://support.mural.co/s/article/Customize-sticky-notes)

Pour le redimensionnement, réutiliser les bords, les coins et les curseurs du canevas membre. Capturer l’incarnation, la portée et la géométrie au début du geste. L’acceptation comparera ces quatre coordonnées avant de modifier la scène. Échap, l’annulation du pointeur et la perte d’accès abandonnent le geste. Après confirmation d’un changement de taille, le double-clic doit reprendre les dimensions dans la même session de contribution. Une annulation et les gestes d’un tiers ne modifient pas cette préférence. Prévoir un moyen de saisir les dimensions au clavier avec la même commande.

Pour styliser une sélection, réutiliser la sélection du composeur, son aperçu et sa reprise après perte de confirmation. Une commande de style peut exprimer la plage et les marques concernées, puis laisser le serveur les appliquer au format canonique. Comparer l’incarnation, le texte et les révisions de texte et de format du même objet. Préserver une modification concurrente de géométrie et les destinations masquées. Éprouver le passage à l’éditeur enrichi après la première mise en forme d’une note simple et la copie de la scène après redémarrage. [Sélection et liens dans Mural](https://support.mural.co/s/article/Hyperlink-text) · [Listes de texte dans Mural](https://support.mural.co/s/article/faq-mural-and-canvas)

## Texte libre contributeur

Réutiliser le placement, le déplacement et le composeur de l’objet texte du canevas. Donner à l’outil **Texte** la même séquence de placement que celle des membres. Le prochain post-it au double-clic reste commandé par l’état du mode **Sélection**. Les formats autorisés de la sélection s’appliquent aux zones de texte éligibles. La taille d’objet, le fond, les liens, le regroupement et les gestes d’atelier continuent de dépendre de leurs capacités existantes. [Parcours de référence](https://support.mural.co/s/article/add-text-to-your-canvas) · [Outils de texte](https://learning.mural.co/lessons/add-titles-and-text-boxes)

Les nouveaux clients annoncent une capacité de texte libre sur la lecture et les commandes visiteur. La réponse garde une liste distincte de celle des post-it et inclut cette capacité dans la version conditionnelle. Dans la transaction, vérifier le type canonique et le droit de l’objet avant toute mutation. La position et le texte partagent les commandes bornées actuelles. La mise en forme partage la comparaison de révision et la conservation des liens canoniques. Les commandes de brouillon et les gestes en attente cessent si la capacité disparaît après reconnexion ou retour d’image.

Versionner la pile privée pour qu’un binaire antérieur ignore une étape de texte libre, y compris si l’objet a disparu après annulation. Attester le type à la confirmation et protéger les têtes d’annulation et de rétablissement avant leur lecture ou mutation. Comparer les capacités des deux onglets sous un même cookie. Exécuter le passage au binaire précédent sur un volume où la création figure dans la pile de rétablissement, puis revenir au candidat. Rejouer aussi le parcours où le binaire précédent a ajouté un post-it.

## Rectangles et ellipses

Réutiliser le placement et les poignées de coin du canevas. Une seule décision canonique détermine quelles formes sont autonomes, ordinaires et géométriquement modifiables. La projection et les transactions appliquent cette décision, avec les contrôles d’admission, de verrouillage et d’atelier existants. Un connecteur publié peut suivre la forme par son ancrage natif. Une tentative d’annuler une création encore référencée suit le garde de dépendance de la scène. Les changements de remplissage et de contour ont des préimages propres et suivent T008c.3d. [Placement et redimensionnement dans Mural](https://support.mural.co/s/article/using-mural-on-an-interactive-display)

La capacité propre aux formes réutilise la preuve de lecture issue de la connexion courante. Une commande compare le type canonique, la génération et les coordonnées observées. Le journal de version 7 atteste le type concret, y compris pour le rétablissement après suppression. Il préserve les piles compatibles tant qu’elles ne contiennent pas de formes. Vérifier une ancienne tête texte, une tête forme sans objet présent, les concurrents géométriques et la reprise de l’historique après retour sur la même base.

## Remplissage et contour des formes simples

Réutiliser les pastilles de couleur de la sélection. Capturer l’incarnation, la portée, la connexion et la propriété canonique avant une commande. Une valeur translucide peut être remplacée par une couleur opaque de même teinte. Attester le champ dans le reçu privé et vérifier séparément ses changements dans les journaux. Le redimensionnement et l’autre couleur restent indépendants. [Personnalisation du fond et du contour dans Mural](https://support.mural.co/s/article/Customize-an-area)

Le journal v8 préserve l’absence historique d’une couleur et la retire lors de l’annulation. Le flux membre transmet le delta d’une couleur explicite. Pour un retrait, réutiliser l’instantané autorisé par compte et preuve SSO de chaque destinataire. Vérifier le retour sur v7 avec une action couleur en tête, une nouvelle action compatible écrite par v7 et la restauration de la pile couleur dans la sauvegarde.

## Partage des tableaux d’organisation

Le propriétaire de l’organisation choisit une politique versionnée depuis les réglages d’organisation et désigne les classifications publiées auxquelles il autorise le partage. Le mode **Fermé** s’applique sans configuration. Le mode **Lecture seule** limite le choix du propriétaire du tableau. **Lecture et contribution** permet aussi un lien d’édition lorsque l’instance autorise ce rôle. Le parcours de référence propose ces deux niveaux d’accès aux visiteurs, avec un réglage d’organisation. [Réglages Mural](https://support.mural.co/s/article/general-settings-in-the-company-dashboard)

Réutiliser les contrôles d’appartenance et de session membre pour l’émission et l’administration, et la classification effective pour la décision de partage. Revérifier la session émettrice au terme de toute dérivation de phrase secrète. L’autorisation durable suit l’échéance du lien, le propriétaire actif, son appartenance, la politique, le placement, la classification et le régime SSO. Bannir les anciens formats cryptographiques pour ce nouveau périmètre afin qu’un retour au binaire précédent ou un détachement du tableau ne donne aucun accès personnel par repli.

La lecture de l’autorité est commune à la validation du jeton et du cookie. Elle s’applique aux instantanés, au WSS, aux écritures et aux rejeux. Enregistrer la base de décision à l’émission et fermer le lien durablement à chaque changement applicable. Vérifier les changements depuis le produit, les mises à jour de la base par le binaire précédent et les notifications aux connexions déjà ouvertes. Pour le registre SSO, purger les autorisations obsolètes après validation au démarrage.

Réaliser le réglage d’administration et le parcours serveur de lecture en premier. Vérifier la contribution avec la même frontière d’autorité et raccorder le dialogue membre par rôle. T010 éprouve ensuite les bascules sur le même volume avec le binaire précédent et la restauration. Les changements de politique s’appliquent en recette isolée avec des organisations et comptes synthétiques. La qualification de l’instance partagée reste dans T011.

Le modèle de données, la grammaire des commandes et les scénarios réversibles font foi pour l’implémentation. [Recherche](research.md) · [Données](data-model.md) · [Contrat](contracts/contribution.md) · [Recette](quickstart.md) · [Tâches](tasks.md)
