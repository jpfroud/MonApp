# Dupliquer une grille indépendante

## Périmètre du premier parcours

La commande **Dupliquer** et **Ctrl/⌘+D** créeront une copie indépendante d’une grille autonome sur le même tableau. Le menu contextuel et la barre de sélection appelleront la même commande. La copie reprend le contenu, le style du tableau, les colonnes typées, leurs formules, l’ordre et les dépendances des lignes, puis les marques, listes et liens du texte des cellules. La grille d’origine et la copie se modifient séparément. Les identifiants de champ et de ligne restent cohérents à l’intérieur de chaque grille. Ils sont stockés sous le nouvel identifiant de grille et sa génération. [Copie indépendante et vue liée dans Miro](https://help.miro.com/hc/en-us/articles/22760922335506-Tables)

Ce parcours s’adresse aux propriétaires et éditeurs habilités à répliquer du contenu. Il vise une seule grille native visible et déverrouillée au niveau du canevas et exclut le rattachement à un cadre ou un groupe, les copies liées, la réflexion privée, les sous-groupes d’atelier, la vue prototype et la présentation. Le premier placement reprend le décalage habituel et tient dans les dimensions actuelles du canevas. Les commentaires, vues personnelles et partagées et métadonnées propres au compte restent associés à la source. Le presse-papiers, les copies entre tableaux, les sélections mixtes et la duplication de l’intérieur d’un cadre nécessitent leurs propres contrats. Le menu et le raccourci éviteront de produire une copie partielle si le serveur ne prend pas en charge l’opération ou si la sélection contient une grille hors périmètre.

## Commandes et transaction

Le serveur annonce la capacité d’écriture à une session membre dont le compte est épinglé. Une commande de création porte un identifiant de commande, la portée d’écriture, l’identifiant et la génération exacte de la source, la révision confirmée qu’a observée le client et le nouvel identifiant de grille. Le serveur calcule le placement et relit le contenu confirmé. Le client ne transmet aucun champ, formule, lien ni mise en forme de cellule en guise de source.

Une transaction SQLite vérifie la session, le SSO, les droits sur le tableau, la classification, la portée et l’état d’atelier. Elle vérifie la génération, le verrou normal et celui de l’animateur, puis recherche les changements apportés à la source depuis l’observation. Cette recherche inclut les écritures uniquement dans le format de cellule. La relecture canonique utilise le texte de la grille, `tableFields.read` et `boardRichCells.read`. Les annexes doivent correspondre à ce texte et à cette grille. Toute annexe incohérente entraîne un refus, y compris un format riche devenu orphelin de son plan de lignes. La nouvelle ligne de scène, les annexes normalisées, le journal, la nouvelle révision et le reçu sont écrits ensemble. Les annexes utilisent les contraintes de taille existantes. La projection complète tient dans l’enveloppe déjà bornée du transport.

Le reçu porte la portée, le compte auteur, le type d’action et son empreinte, les identifiants et générations utiles et une empreinte de la copie confirmée. Rejouer le même identifiant et la même demande retourne le reçu avec les droits courants. Une demande différente avec le même identifiant échoue. Le rejeu ne crée aucune seconde grille et ne republie pas une ancienne révision.

**Annuler** s’appuie sur le reçu de création et la génération courante de la copie. Si quelqu’un a modifié la copie, déplacé ou formaté une de ses cellules, ajouté un commentaire, un verrou, un lien, une vue partagée ou une autre dépendance que l’effacement ferait perdre, le serveur refuse. La garde de concurrence détecte également une modification suivie de son inverse. Seul cet effacement contrôlé peut acquérir dans la transaction le permis existant de suppression d’une grille enrichie. Son reçu confirme l’annulation sans modifier la source.

**Rétablir** vérifie le reçu d’annulation et l’intégrité du contenu conservé de la copie. Il reproduit la copie à sa position confirmée, sous une nouvelle génération, après revalidation du cadrage et des droits. La source peut depuis avoir changé ou disparu. Si les données conservées ne permettent plus de restituer un contenu exact, le serveur refuse. Un abandon ou un conflit laisse le tableau et l’historique précédemment confirmés intacts.

## Temps réel et compatibilité

Le journal garde les opérations `create` et `delete` historiques. Un client ancien reçoit l’objet du tableau et les attributs de cellule qu’il sait déjà lire. Les compléments de mise en forme passent par les capacités existantes des cellules, listes et liens. Un client sans ces capacités garde la projection ordinaire et ne reçoit aucune annexe brute ni aucun reçu d’un autre compte. Une reconnexion membre recharge la scène canonique et les annexes correspondant aux droits renégociés. Les visiteurs restent sur leur projection existante.

Une réouverture sous le binaire précédent doit rendre la copie visible, préserver ses annexes et ne contourner ni la garde de suppression enrichie ni les protections de réécriture sur une cellule. Le retour au binaire courant doit relire les mêmes identifiants, formules, relations, styles et liens. Les opérations du binaire précédent sur la cible invalident une annulation si elles introduisent une modification ou une dépendance courante.

## Critères d’acceptation

- Une grille synthétique typée, avec formule, dépendance de lignes, couleur et lien de cellule, se duplique au menu et au clavier. Un lecteur autorisé voit la copie et son format selon sa capacité, en direct et après reconnexion.
- Modifier ensuite les cellules de la source ne modifie pas la copie, même après annulation, redémarrage du serveur et rétablissement de la version copiée. Le même identifiant de commande rejoué après perte de réponse ne crée qu’une copie.
- Un éditeur déchu, une portée expirée, un verrou, une classification restrictive, une source remplacée, une taille excessive ou une sortie des bornes du canevas laissent la scène et la révision intactes. Une édition de source ou de copie entre observation et écriture est détectée, y compris un changement de format sans changement de texte.
- Une annotation ou une dépendance ajoutée à la copie rend son annulation non destructive. Un client et un serveur historiques lisent la scène sans exposer de compléments non négociés et laissent les gardes de données actives sur une base d’essai.

## État de réalisation

Le témoin produit reproduit l’ancien paquet de création d’un objet. Le texte copie correctement, alors que le nouveau profil est vide et que la mise en forme riche reste attachée à la source. Le même témoin confirme que la suppression ordinaire refuse une grille contenant des cellules enrichies. La commande et son historique spécialisé restent à activer après preuve des trois transitions et du retour réel au binaire précédent. [Témoin produit](../../../tests/product/table-rich-cell-runtime.test.mjs)
