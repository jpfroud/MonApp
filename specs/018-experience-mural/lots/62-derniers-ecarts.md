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

**Point 1 livré, points 2 à 9 non commencés.** T77 reste ouverte.

- **Vote.** Le début, la fin et l’effacement d’un vote envoient un signal sans contenu aux membres et aux visiteurs contributeurs. Chaque page relit alors le vote par sa route habituelle, avec ses propres droits. La relecture toutes les deux ou trois secondes reste en secours, et c’est elle qui met à jour le nombre de votants.
- **Mesuré** entre la demande et l’affichage, sur la même machine : le plus souvent de 30 à 360 ms sous les trois moteurs. Machine chargée, des pointes à 517, 558, 1 283 et 1 548 ms (les deux dernières sous WebKit).
- **Effacement.** Les résultats déjà affichés chez un visiteur ou un membre disparaissent avec le vote. Avant, ils restaient, et « Voir les résultats » menait à une erreur.
- **Contrôles.** `pnpm check`, `pnpm build` ; essais produit du vote et de la présence des visiteurs ; `voting` sous Chromium, Firefox et WebKit. L’essai coupe la relecture périodique et échoue si l’on retire le signal.
- **Relecture de sécurité** : rien de bloquant ; deux points importants corrigés (résultats restés après l’effacement, signal émis pour une demande rejouée).
- **Restes mineurs.** Non essayés : une salle de 120 visiteurs derrière une même adresse, et la connexion d’entreprise obligatoire. Un signal reçu pendant une panne avance une fois la relecture suivante. `docs/security/controls.md` ne cite pas encore ce signal.

## Reprise

Commencer au point 2. L’écart existe toujours : `isSelectionLockTarget` (`server/sticky-lock-batch.mjs`) et `isFacilitatorLockTarget` (`server/facilitator-lock-contract.mjs`) limitent le verrou d’animation aux post-it, textes et ellipses hors zone et hors groupe. Les écarts 3 à 9 n’ont pas été vérifiés dans le code.

Piste pour les deux niveaux, **ni construite ni essayée**, sans changer le schéma ni activer `sqlite-v3` :

- Garder le verrou d’animation des autres types dans une ligne masquée de `board_objects` par objet (`:hold:<id>`, `deleted = 1`, `created_revision = 0`, contenu `{ generation, token }`), comme `:tags` et `:canvas`. Un champ dans l’objet est à éviter : `validateObjectFields` refuse un champ inconnu, donc une version précédente refuserait l’objet à l’import ou à la copie.
- L’objet est retenu si `generation` égale son `created_revision` et s’il est toujours `locked`. Une version précédente n’y voit qu’un verrou ordinaire, qu’un éditeur peut lever : à écrire dans le guide d’exploitation.
- `requireMutable`, `isHeld`, `state`, `place` et `release` (`server/facilitator-locks.mjs`) deviennent communs aux deux rangements. Le SQL lit aussi `board_facilitator_locks` directement dans `visitorObjectProjection` (`server/store.mjs`), `motion-targets.mjs`, `typing-targets.mjs` et `sticky-unlock-all.mjs` : **quatre endroits à compléter, sinon un verrou serait contourné ou mal montré**.
- À vérifier aussi : restauration d’une version, zone ou grille qui contient un objet retenu, copies liées, purge des objets supprimés, archivage.
- Dans la page : `hasLockLevels`, `isRootFacilitatorLockTarget`, `protectionTargets`, `facilitatorTransport` et `protectionIntent` (`src/App.tsx`), derrière un drapeau du message `snapshot`.
- Déplacer ou supprimer sans détour : lever, agir et reverrouiller dans une même transaction du serveur, réservée à `canFacilitate`, avec une seule annulation. `removeNow` et `removableWhileLocked` refusent aujourd’hui les zones, groupes et grilles.

Aide publique de Mural, lue le 23 décembre 2026 : [le verrou d’animation](https://learning.mural.co/lessons/keep-content-in-place-with-facilitator-locking-copy) réserve la pose et la levée aux animateurs. Les pages lues ne disent pas si l’animateur déplace sans déverrouiller, ni quels types se verrouillent. Pour la rotation (point 4), [la page des objets](https://support.mural.co/s/article/objects-in-mural) la décrit pour « un objet », sans liste d’exceptions. Pour le mode privé (point 5), les pages lues ne décrivent pas ce que voient les autres. Restent à lire : `support.mural.co/s/article/facilitator-lock-your-content` et `support.mural.co/s/article/private-mode`.

## Décisions prises en autonomie

- **Signal sans contenu** plutôt que l’état du vote dans le message. Les droits, l’anonymat et les totaux restent contrôlés à un seul endroit, au prix d’une lecture de plus. Retour en arrière : retirer les appels à `votingChanged` dans `server/index.mjs` ; les pages reprennent la relecture périodique.
- **Lectures réparties sur 120 ms**, pour qu’une salle entière ne lise pas au même instant.
- **Relais après le point 1.** Le contexte atteignait la limite prévue, et le point 2 touche les droits : mieux vaut une session neuve qu’un verrou à moitié posé.
