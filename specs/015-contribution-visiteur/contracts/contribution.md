# Contrat de contribution visiteur

## Émission et admission

Le propriétaire choisit le rôle à la création. La lecture seule reste le défaut compatible. Le mode de contribution demande un déploiement autorisé et un tableau éligible. Un changement de droit crée un nouveau lien après retrait de l’ancien. La phrase secrète est facultative et le jeton est protégé dans les deux modes. Le rôle apparaît dans les réponses propriétaire et visiteur quand il a été établi par le serveur. Le marqueur d’interface éventuel du fragment ne confère aucun droit.

Le pilote personnel utilise `MONAPP_VISITOR_CONTRIBUTION=1` en plus des réglages HTTPS des liens visiteurs. Le serveur lit la valeur à son démarrage et annonce la capacité au propriétaire du tableau personnel éligible. Pour revenir à un binaire historique, retirer durablement les liens de contribution à fermer avant le changement d’image et contrôler leur refus après retour au candidat. Une suspension de configuration seule masque l’admission sans supprimer les enregistrements.

Les mutations desservies sous `/api/visitors/` exigent l’origine canonique, le cookie visiteur sécurisé et un unique `X-MonApp-Visit` correspondant à la session. Le canal WSS de projection vérifie la même portée avant sa première lecture et à chaque reprise. Il vérifie l’origine à l’ouverture. Aucun jeton brut ne figure dans les paramètres de l’URL, les trames de présence, le journal ou les reçus.

La première trame après ouverture du canal de contribution identifie le lien. Le message `ready` donne un repère de continuité opaque pour cette session seulement. Le client l’épingle dans `X-MonApp-Visit-Scope` pour ses écritures. En cas de changement de repère, il écarte les intentions de la session précédente. L’onglet garde l’identifiant du lien en mémoire d’historique pour que le rechargement relise le même tableau.

## Politique d’organisation

Les réglages **Liens visiteurs de l’organisation** apparaissent pour le propriétaire de l’organisation. Le mode **Fermé** est initial. Il peut ouvrir la **Lecture seule** ou la **Lecture et contribution** aux classifications publiées qu’il sélectionne. Seuls les niveaux qui permettent la réplication sont proposés. Un plancher automatique restrictif, une obligation SSO ou un compte émetteur suspendu bloquent l’accès.

`GET /api/organizations/:id/visitor-link-policy` lit ce réglage. `PUT` compare `expectedVersion`, prend le `mode` et les `allowedLabelIds`, puis révoque les liens existants à chaque modification confirmée. Ces opérations exigent la session actuelle et le compte épinglé par `X-MonApp-Account`. La gestion du lien par le propriétaire du tableau exige aussi ce compte épinglé. Lors d’une dérivation de phrase secrète, le serveur compare la base d’autorisation avant et après le calcul.

L’autorisation acquise suit le propriétaire et l’échéance du lien après fermeture de la session membre. Le jeton, le cookie et la garde d’organisation sont distincts des liens personnels. Le serveur compare le placement, la classification effective, les versions du catalogue, de la politique et du SSO pour chaque ouverture ou utilisation du lien. Un retrait ferme l’accès et précède la diffusion aux visiteurs. Un changement suivi d’un retour à l’état précédent demande un nouveau lien.

## Commandes de scène

Chaque commande recevable du premier incrément contient un identifiant d’opération, le type d’action et les champs explicitement prévus. La création insère un post-it vierge ou avec son premier texte et conserve son identifiant sur tout le parcours. La mise à jour compare l’identifiant, l’incarnation et les champs attendus pour le texte ou la position. Les limites géométriques et textuelles existantes restent applicables. La commande ne confère pas d’action sur un objet verrouillé ou lié, un brouillon privé, un tableau différent ou une fonction réservée au compte membre.

Le snapshot de contribution indique la génération des post-it autonomes éligibles, y compris les générations négatives des imports. Il indique si leur texte peut être modifié. Une note enrichie peut être déplacée ou recolorée et conserve sa mise en forme. Le navigateur capture l’incarnation au début du geste, y compris pendant une création locale en attente, puis l’utilise pour la commande.

L’instantané de chacun des deux rôles peut inclure `textFormats`, une liste d’entrées `{objectId, format}` pour les post-it et objets texte déjà visibles. Chaque entrée correspond à la même incarnation et au texte publié. La projection conserve la mise en forme visuelle et les listes et retire les destinations des plages liées. Le droit `textEditable` se calcule sur le format canonique. Le serveur lit ces formats avec les objets et applique le budget de l’instantané à l’ensemble. La version d’instantané dépend aussi du contrat de projection afin de renouveler la lecture conditionnelle lors d’un changement de binaire.

La capacité `contribution.noteColor` annonce la palette et entre dans la version de l’instantané. La commande compare la paire attendue `{color, fill}`. Une propriété absente est représentée par `null` dans cette paire. Elle applique une couleur hexadécimale au fond effectif, `fill` s’il est renseigné, sinon `color`. L’annulation rétablit la valeur précédente ou supprime le champ s’il était absent. Les membres qui annoncent `noteStyleResets=1` reçoivent ce retrait dans le flux par un `null`. Les anciens clients membres reçoivent un instantané à la révision confirmée où le champ est absent. Une modification confirmée d’un tiers sur l’un des deux champs écarte l’action conflictuelle.

La capacité `contribution.noteResize` annonce les poignées et le réglage de taille. Le geste et le réglage comparent la géométrie `{x, y, w, h}` capturée avec l’incarnation du post-it. La commande transmet ces quatre valeurs avant et après le geste. Une dimension modifiée atteint au moins 16 unités. Une ancienne dimension inférieure peut rester en place sur l’axe inchangé ou être rétablie par l’historique. Annuler un redimensionnement contrôle les interventions de tiers sur la position et les dimensions. Le double-clic en dehors d’un objet reprend les dimensions valides du dernier redimensionnement confirmé pendant la même visite. Le changement de portée efface cette préférence.

Dans la transaction, revérifier la session, l’échéance, le lien, le droit, la portée, la politique et les invariants de l’objet avant de lire un reçu ou de muter la scène. L’objet, la révision, le reçu et l’attribution se confirment ensemble. Un rejeu identique valide retourne la révision initiale et ne génère ni révision ni diffusion supplémentaire. Un contenu différent sous le même identifiant et une perte d’accès sont refusés. Les notifications sortent après le commit et les projections ne contiennent que les changements visibles par leur audience.

## Historique et annulation

Le propriétaire et les membres autorisés voient les 100 dernières entrées du tableau dans l’ordre inverse des révisions, y compris les contributions des visiteurs. Un pseudonyme de session identifie leur auteur. Les annulations et rétablissements apparaissent comme de nouvelles révisions et ne sont pas proposés parmi les suppressions à restaurer par un membre.

L’instantané de contribution réserve `contribution.history` à la session en cours. Les champs `undo` et `redo` exposent chacun l’identifiant de la prochaine commande d’origine ou `null`. Les commandes `undo` et `redo` acceptent un nouvel `id` idempotent et le `targetOperationId` annoncé. Elles respectent la portée en cours et les mêmes règles d’admission que la création. L’historique privé couvre au plus 100 contributions confirmées de cette session et disparaît avec elle.

Le serveur vérifie l’incarnation de la note et les changements du champ entre les révisions. Une intervention confirmée d’un tiers sur le champ concerné écarte l’action conflictuelle de la pile active sans avancer la révision. L’annulation d’une création refuse également de retirer une note encore reliée ou commentée. Le rétablissement d’une création réutilise l’identifiant de la note avec une nouvelle incarnation. Les formats de pile peuvent coexister sur le même volume. Après un changement de binaire, seule la pile qui couvre la dernière révision confirmée de l’auteur peut être reprise. Un binaire antérieur affiche la couleur et les dimensions confirmées et écarte proprement l’historique qu’il ne sait pas rejouer.

## Reconnexion et retrait

Le navigateur reprend à partir d’un instantané autorisé en cas de perte de révision. Une commande non confirmée n’est jamais renvoyée depuis une autre session ou après révocation. Le serveur retire les connexions affectées lors des changements de droit et refuse immédiatement leurs nouvelles demandes. L’ouverture du canal après fermeture n’obtient aucun état. Une échéance affichée localement ne sert pas de preuve du droit.

Si le reçu est perdu, le canevas montre les derniers objets confirmés. Un rejeu explicite conserve la commande et son identifiant. Le journal visiteur et le journal membre suivent la même révision de tableau. Le flux délégué conserve l’ordre et la projection restreinte des deux journaux.
