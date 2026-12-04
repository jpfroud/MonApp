# Contribution à un tableau par lien sans compte

Spécification du 4 décembre 2026. Partage d’un tableau sans inscription demandé pour la parité avec Mural. [Référence](https://support.mural.co/s/article/introduction-to-collaborator-types)

## US1 · Choisir l’accès depuis Partager

Le propriétaire choisit **Lecture seule** ou **Peut contribuer**, avec une durée et la protection facultative déjà disponible. Après confirmation, il copie un lien associé à ce seul tableau. Le dialogue indique le droit accordé et l’échéance. Le lien suit le réglage de l’instance et la politique applicables au tableau.

1. Étant donné un tableau personnel éligible sur une instance HTTPS autorisée, quand le propriétaire choisit explicitement **Peut contribuer**, le lien ouvre une session visiteur dotée de cette capacité.
2. Étant donné un lien existant ou créé sans choix de contribution, une personne qui l’ouvre obtient la lecture seule. La politique de partage restrictive masque la contribution et le serveur refuse sa création.
3. Étant donné un accès actif, un changement de rôle demande de retirer le lien et d’en émettre un nouveau. L’ouverture simultanée d’un lien retiré n’étend aucun droit.

## US2 · Travailler avec un membre depuis un navigateur vierge

L’invité ouvre le lien et rejoint le tableau sans adresse e-mail ni inscription. Le tableau indique son droit et affiche un pseudonyme de session à ses collaborateurs. La session membre de l’appareil garde son propre domaine d’accès.

1. Dans deux contextes de navigateur, le membre et l’invité voient le même canevas. L’invité crée un post-it au double-clic, saisit du texte puis déplace le post-it. Le membre voit la création et les changements confirmés. Un rechargement et le redémarrage du serveur conservent les opérations confirmées.
2. Les étapes suivantes ajoutent les objets et actions du canevas couverts par la politique visiteur, avec les mêmes gestes de sélection, de manipulation et de mise en forme que le tableau membre. Les commentaires et les contributions d’atelier relèvent de droits distincts. Chaque famille d’opérations a son propre cas de recette avant ouverture.
3. Une opération autorisée envoyée une seconde fois après perte d’acquittement produit la même confirmation, dans la même session encore valide. Une visite en lecture seule ou sur un autre tableau reste en lecture seule ou se voit refuser l’accès. Les permissions de partage, d’administration, de bibliothèque et de synchronisation entre tableaux restent réservées à leurs audiences existantes.
4. Les deux rôles visiteurs voient les polices, les styles et les listes appliqués au texte des post-it et des objets texte publiés. Un changement de format seul est visible dans la visite ouverte. Les destinations des liens enrichis restent dans la projection membre. Une modification du texte invité conserve cette protection même si le filtrage masque toute la mise en forme du post-it.
5. Un contributeur qui sélectionne un post-it autorisé peut régler la taille automatique ou manuelle, l’alignement, le gras, l’italique et la couleur du texte. Le passage au manuel reprend la taille enrichie affichée dans la plage de réglage. Le style appliqué au post-it conserve les styles explicites de sélection et les liens canoniques. Une mise en forme est visible dès le geste et rejoint les autres sessions après confirmation. L’annulation et le rétablissement respectent les changements confirmés du même champ.
6. Au double-clic sur un post-it autorisé, le contributeur peut choisir la police, les marques et les listes dans le composeur. Le texte d’un post-it contenant un lien enrichi masqué reste sélectionnable en lecture seule. La mise en forme de la sélection conserve les destinations enregistrées. Sur une note sans lien enrichi, le contributeur peut continuer à saisir après la première mise en forme.

## US3 · Révoquer et gouverner la contribution

Le propriétaire retire l’accès d’un seul geste. L’instance et l’organisation gardent la maîtrise du partage externe.

1. Après révocation ou expiration, le tableau ferme la session existante. Toute nouvelle lecture ou écriture est refusée dès sa validation côté serveur. Les opérations confirmées avant la révocation restent dans le tableau. La confirmation d’une opération passée ne rétablit pas l’accès actuel.
2. Le transfert, l’archivage, le changement de placement vers une portée inéligible et la suspension de l’émetteur ferment l’accès. La recette vérifie aussi le cas où une commande est déjà en file.
3. La contribution par lien sur un tableau d’organisation exige une autorisation explicite de l’organisation, celle du propriétaire pour ce tableau et une classification qui permet ce partage. Une obligation SSO pour le destinataire ferme l’accès anonyme. Un changement de politique, de classification ou de preuve applicable révoque l’admission et la collaboration ouvertes. Les invitations aux activités restent bornées à leur activité.
4. L’administrateur d’organisation choisit **Fermé**, **Lecture seule** ou **Lecture et contribution** et sélectionne les classifications auxquelles il ouvre ce partage. Le réglage initial est **Fermé**. Le propriétaire choisit le droit du lien dans la limite de cette politique et de l’instance. Le tableau doit porter une classification effective publiée, explicitement autorisée et compatible avec la réplication. Un tableau sans classification effective reste fermé.
5. Le lien reste valable jusqu’à son échéance si l’émetteur se déconnecte. La perte d’appartenance, de droit de propriété ou d’accès au compte ferme le lien. Tout changement du réglage révoque les liens existants de l’organisation, y compris si le rôle qu’ils accordaient reste autorisé.

## Critères mesurables

- **A01** · Un lien lecture déjà créé conserve son comportement avec un nouveau binaire. Les liens de contribution sont refusés par une version historique sans ce mode. Restauration et retour de version conservent les objets confirmés et ferment les accès temporaires selon le plan.
- **A02** · Chromium, Firefox et WebKit passent création du lien, ouverture dans un contexte vierge, création, saisie, déplacement, réception distante, rechargement et révocation. Le parcours de lecture existant passe avec et sans phrase secrète.
- **A03** · Un même identifiant d’opération ne produit qu’une révision pour son auteur de session. Les refus d’autorisation, d’objet verrouillé, de réplique liée, de changement de génération, de révocation et d’expiration gardent la révision initiale.
- **A04** · Le serveur ne donne accès qu’à la projection autorisée du tableau. Les routes de compte, d’export, de partage et de gestion, les informations de membres et les brouillons privés restent inaccessibles via la session visiteur. Les reçus ne contiennent ni adresse de courriel, ni jeton, ni phrase secrète.
- **A05** · Une modification de politique pendant l’admission ou pendant une opération en attente laisse la base cohérente. Un invité confiné à un tableau ne peut ni faire converger un objet lié d’un autre tableau ni créer une appartenance membre.
- **A06** · La recette finale mesure un atelier mélangeant membres et visiteurs sur le même tableau, avec convergence et contrôle des limites de session. Le seuil global de 120 éditeurs demeure dans la qualification du produit.
- **A07** · Les trois moteurs dessinent la mise en forme et les listes du même objet dans les deux rôles visiteurs. Un changement de format renouvelle la projection conditionnelle. Les destinations restent absentes des réponses et du canevas visiteur. Une note dont tout le format est filtré reste protégée de l’édition de texte simple. Le budget de l’instantané couvre aussi les formats projetés.
- **A08** · Les trois moteurs passent l’aperçu de taille, la confirmation avec un membre qui déplace le même post-it, le retour arrière, les autres réglages, un panneau dans un petit canevas et le retour du focus au clavier. Une destination enrichie reste disponible côté membre. Un client membre antérieur et un redémarrage retrouvent le style canonique.
- **A09** · La mise en forme d’une sélection qui chevauche deux liens masqués conserve les deux destinations et un déplacement concurrent. Elle se confirme, s’annule et se rétablit sur les trois moteurs. Le visiteur reprend la saisie après une première mise en forme sur une note sans lien. Le serveur refuse une destination fournie par le visiteur, un changement de texte sur une note protégée et une écriture fondée sur une révision de texte ou de format dépassée.
