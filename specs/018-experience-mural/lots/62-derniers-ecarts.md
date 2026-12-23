# Lot 62 · Derniers écarts connus avec Mural

**But.** Demande du propriétaire, 23 décembre 2026 : « Là je vais plus faire de recette, à toi de tester et continuer ». Combler ce que [l’usage comparé](../../../docs/project/usage-compare.md), seconde partie, laisse « en partie » et qui ne demande ni service extérieur, ni nouveau droit. Tâche T77.

Dans cet ordre, après avoir vérifié que l’écart existe encore :

1. **Vote** : son début, sa fin et ses résultats arrivent chez les autres en moins d’une demi-seconde, au lieu de deux à trois.
2. **Verrous** (168, 169) : l’animateur déplace ou supprime plusieurs objets verrouillés sans détour ; deux niveaux de verrou pour tous les types.
3. **Sélection** (171) : poignée commune même avec une zone.
4. **Tourner** (199) : tableaux, documents, cartes et nœuds, si Mural le fait ; sinon le noter et passer.
5. **Mode privé** (309) : images et tableaux, contour neutre chez les autres sans rien révéler du contenu. Relecture de sécurité.
6. **Réglages avancés du partage** (rang 10) : trois onglets courts.
7. **SVG** net de très près (202), assaini comme aujourd’hui ; **PNG** jusqu’à 14 000 points si la mémoire le permet (359).
8. **Salon favori** (366) et réglages du salon (362).
9. **Copie liée** : courbure, bouts et tirets d’un connecteur ; écarts d’un tracé façonné quand on agrandit un groupe ; export Visio des traits coudés.

**Réservé au propriétaire, à ne pas construire** : dupliquer le tableau d’une autre personne et voir ses versions en tant qu’éditeur (360, 368), suppression définitive (367), GIF, photos, courriels, services reliés, options éteintes.

**Schéma SQLite.** Inchangé. Si un point l’exige, champ facultatif d’un objet ou accord de la session parente.

## Résultat

**Points 1 et 2 livrés, point 5 non commencé.** Les points 3, 4 et 6 à 9 sont à l’autre relais. T77 reste ouverte.

### Point 1 : vote

- **Vote.** Le début, la fin et l’effacement d’un vote envoient un signal sans contenu aux membres et aux visiteurs contributeurs. Chaque page relit alors le vote par sa route habituelle, avec ses propres droits. La relecture toutes les deux ou trois secondes reste en secours, et c’est elle qui met à jour le nombre de votants.
- **Mesuré** entre la demande et l’affichage, sur la même machine : le plus souvent de 30 à 360 ms sous les trois moteurs. Machine chargée, des pointes à 517, 558, 1 283 et 1 548 ms (les deux dernières sous WebKit).
- **Effacement.** Les résultats déjà affichés chez un visiteur ou un membre disparaissent avec le vote. Avant, ils restaient, et « Voir les résultats » menait à une erreur.
- **Contrôles.** `pnpm check`, `pnpm build` ; essais produit du vote et de la présence des visiteurs ; `voting` sous Chromium, Firefox et WebKit. L’essai coupe la relecture périodique et échoue si l’on retire le signal.
- **Relecture de sécurité** : rien de bloquant ; deux points importants corrigés (résultats restés après l’effacement, signal émis pour une demande rejouée).
- **Corrections relues** par une seconde relecture : les totaux d’un vote effacé partent aussi après une lecture refusée, lente ou coupée, et avec la fenêtre des résultats ouverte. Un nouveau vote les retire tout de suite chez le visiteur.
- **Restes mineurs.** Non essayés : une salle de 120 visiteurs derrière une même adresse, et la connexion d’entreprise obligatoire. Un visiteur qui avait vu les totaux comprend qu’ils ont été retirés. Un vote ouvert puis fermé en moins d’une demi-seconde peut lui échapper.

### Point 2 : verrous

- **Deux niveaux pour tous les types** : image, tableau, zone, forme, trait, carte, document, code. Seuls restent au verrou ordinaire les objets déjà dans une zone ou un groupe, et les copies liées.
- **Sans détour.** Au clic droit, l’animateur choisit « Déplacer sans déverrouiller » (souris ou flèches) ou « Supprimer malgré le verrou », zones et groupes compris. Une seule annulation, et chaque verrou garde son niveau.
- **Refus par le serveur** pour tous les autres, visiteurs compris, sur tous les chemins d’écriture relevés par la relecture. Un déclencheur propre à la connexion sert de filet ; le schéma du fichier est inchangé et `sqlite-v3` reste éteint.
- **Versions antérieures.** `63cd2828` et `7fd81eda` **ignorent ce niveau** : elles montrent un verrou ordinaire, qu’un éditeur peut lever. Au retour, un objet resté verrouillé retrouve son niveau ; un objet levé reste libre. Écrit dans [le guide](../../../docs/operations/rolling.md).
- **Relecture de sécurité** : rien de bloquant, trois points importants. Deux corrigés : un objet retiré malgré son verrou ne revient qu’à l’identique, et les totaux partent aussi sur un accès refusé. Le troisième, la limite des versions antérieures, est documenté mais demeure. Les corrections ont été relues à leur tour : deux points importants, corrigés (la corbeille refusait un retour légitime, l’aperçu en direct relisait trop de contenu). Ces deux dernières retouches sont couvertes par des essais, sans troisième relecture.
- **Limites.** Une grille verrouillée ne se supprime pas sans être déverrouillée, ni un document ou un tableau à texte mis en forme. Le contrôle préalable au retour ne compte pas ces verrous. Le geste reste possible à l’animateur pendant une présentation, comme une modification ordinaire. Non essayé : un tableau de planification verrouillé dont une colonne voisine change de hauteur.

## Reprise

**Point 5, mode privé (309).** Lu dans le code, rien de construit.

- Les autres membres voient déjà un contour neutre des post-it, textes, formes et traits privés (`PrivateNotes.tsx`), aligné sur dix unités. Les visiteurs ne reçoivent aucun contour.
- Une image ou un tableau demandé pendant une manche attend dans la page de son auteur (`src/facilitation/held-images.ts`) et se pose à la fin. Personne d’autre n’en voit le contour.
- Pour les accepter, il faut les garder au serveur. La liste fermée de `server/private-object-style.mjs` exclut tout fichier, et sa description se code dans la colonne de texte de la note : trop court pour une image. Piste **ni construite ni essayée** : une ligne masquée par objet privé, lue par son seul auteur, avec le contour existant pour les autres. À vérifier : quotas, archive, versions, copie, purge à la fin de la manche, et ce qu’une version antérieure en publierait.
- Aide de Mural, lue le 23 décembre 2026 : les autres voient un contour des objets sans leur contenu. Les types couverts ne sont pas donnés.

## Décisions prises en autonomie

- **Signal sans contenu** plutôt que l’état du vote dans le message. Les droits, l’anonymat et les totaux restent contrôlés à un seul endroit, au prix d’une lecture de plus. Retour en arrière : retirer les appels à `votingChanged` dans `server/index.mjs` ; les pages reprennent la relecture périodique.
- **Lectures réparties sur 120 ms**, pour qu’une salle entière ne lise pas au même instant.
- **Relais après le point 1.** Le contexte atteignait la limite prévue, et le point 2 touche les droits : mieux vaut une session neuve qu’un verrou à moitié posé.
- **Verrou dans une ligne masquée** plutôt qu’un champ de l’objet, qu’une version antérieure refuserait à l’import. Prix : ces versions ignorent le niveau. Retour en arrière : retirer `objectHolds` du message `snapshot` masque les commandes, les verrous posés restent tenus.
- **« Déplacer sans déverrouiller » au clic droit**, et non un déplacement direct : un objet verrouillé ne bouge pas par mégarde.
- **Retour à l’identique seulement** pour un objet retiré malgré son verrou : ni un membre ni l’animateur ne le ramène libre ou modifié.
- **Un rectangle accepte désormais le verrou d’animation** sans le registre v3 ; quatre essais existants ont été adaptés à cette règle.
- **Relais après le point 2.** Le point 5 demande un nouveau rangement de données privées : mieux vaut une session neuve.
