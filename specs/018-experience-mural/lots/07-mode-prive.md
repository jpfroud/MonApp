# Lot 07 · Mode privé sur le canevas

**But.** [Référence, section 9, Mode privé](../reference-mural.md#9-animation). Tâche T16. Après le lot 06.

**Choix technique** ([plan](../plan.md), choix 6) : garder la manche privée de `server/private-workshop.mjs`. Chacun écrit sa note sur son propre canevas ; les autres ne reçoivent qu’un contour, jamais le texte. Le style tient dans le champ `text` par une enveloppe compacte introduite par un caractère de contrôle que l’utilisateur ne peut pas saisir ; texte simple quand le style est celui par défaut. Aucun changement de schéma.

**Repères.** 200 notes par manche, 20 par auteur, 1 000 caractères. La révélation publie des post-it 188 × 160 : les aligner sur le carré 160 (`server/private-workshop.mjs`, `server/frame-stages.mjs`, `server/board-note-grants.mjs`).

**À vérifier d’abord.** Aucun navigateur ne doit recevoir le texte d’un autre avant la révélation : test sur les messages réseau, pas sur l’écran.

**Résultat.** Code écrit et poussé le 22 décembre 2026, clôture remise à la session suivante (voir « Reste à faire »). Code : `src/facilitation/` (`use-private-mode.ts`, `PrivateNotes`, `PrivateBar`, `PrivateNotice`), `server/private-workshop.mjs`, `server/private-note-style.mjs`. Menaces : TM-048.

- **Lancer** : « Animer › Mode privé » : afficher les auteurs à la fin, laisser les autres éditeurs terminer, laisser chacun révéler avant la fin.
- **Écrire** : chacun pose ses post-it sur le tableau avec l’outil, le raccourci, le collage ou « Post-it en série ». Déplacer, agrandir, colorer, changer de format, dupliquer, annuler. « Mes post-it en liste » sert au clavier, au lecteur d’écran et au téléphone.
- **Voir** : les autres post-it sont des contours gris, sans texte, couleur, forme ni auteur. Une barre noire donne le nombre et l’état.
- **Révéler** : confirmation, puis tout apparaît ensemble, dans la zone qui entoure chaque post-it. Les post-it révélés font 160 × 160 par défaut.
- **Ne rien perdre** : l’envoi reprend seul après une coupure. Ce qui n’a pas pu partir avant la fin est rendu à son auteur, à copier, jamais publié à sa place.

**Confidentialité vérifiée d’abord**, avec propriétaire, éditeur, lecteur et visiteur : messages réseau, API, historique, recherche, copie, archive, liste des tableaux (dernière personne active) et accueil. Trois fuites possibles ont été fermées au serveur : le curseur, la vue et le laser de l’auteur ; un post-it commun envoyé par une page qui ignore la manche ; l’ordre d’écriture dans une révélation sans auteurs.

**Contrôles passés avant la dernière fusion de la branche distante** : suite produit, 1 997 tests, 1 939 réussis, 0 échec, 58 ignorés par la suite ; 12 fichiers de parcours, 130 réussis sur 131 : `private-workshop` (5), `cursor-chat`, `external-board-paste`, `workshop-tools`, `board-call`, `object-activity`, `canvas-context-menu`, `connector-step`, `board-plain-text`, `sticky-quick-actions`, `sticky-reactions`, `voting`. L’échec était dans `voting` : le parcours rechargeait la page avant que la réponse perdue soit coupée. Il attend maintenant cette coupure.

**Après cette fusion** : types, construction, et `voting` trois fois de suite. Rien d’autre n’a été rejoué.

Relectures indépendantes du code et de la sécurité faites ; constats corrigés, ou inscrits ci-dessous. Écrans regardés à 1440 px avec un animateur, un membre, un lecteur et un visiteur, à 390 px avec un membre et un visiteur.

**Reste à faire**

1. Rejouer la suite produit et les 12 parcours ci-dessus sur le code fusionné, puis des voisins jamais joués avec ce lot : `laser`, `canvas-sticky-*`, `sticky-batch`, `sticky-frame-drop`, `visitor-*`, `home`, `activity-history`, `touch-editor-qualification`, `board-shell-guards`.
2. Contre-lecture des corrections, commencée puis arrêtée sans résultat. À regarder surtout : file d’envoi et notes refusées (`use-private-mode.ts`), reprise d’un post-it refusé (`reclaim`), départ du tableau retenu par une note non enregistrée, refus `sticky_private_workshop` dans `server/store.mjs`.
3. ~~Vote, totaux dès un votant avec un avertissement~~ : fait le 22 décembre 2026, décrit dans la [fiche 06](06-vote.md) et l’[ADR-0003](../../../docs/adr/0003-votes-sur-les-objets.md). 14 tests produit du vote et les 4 parcours de `voting` réussis.
4. ~~Vote, clics perdus juste après le lancement~~ : deux causes trouvées, voir « Clics de vote perdus » ci-dessous.
5. Cocher T16 et passer le lot à « livré ».

**Clics de vote perdus**, étudiés le 22 décembre 2026.

- **Défaut de l’application, corrigé.** Une lecture partie juste avant « Lancer le vote » pouvait répondre après lui et montrer la barre avant la réponse du lancement. La personne qui lance n’était pas encore en mode vote : ses clics atteignaient le canevas sans vote ni envoi. Elle y entre maintenant dès que la barre paraît, et la réponse tardive n’efface plus ses votes (`perform`, `src/facilitation/use-voting.ts`). Un parcours de `voting` impose cet ordre ; il échoue sans chaque moitié de la correction.
- **Outil d’essai.** `seed` envoie les objets un par un, et le tableau se cadre sur les premiers arrivés : trois cadrages différents en 30 essais, décalés de 0, 100 ou 200 px. En visant comme si la vue était centrée, 16 essais sur 30 perdent des clics ; en visant la position réelle, aucun sur 60.
- **Fréquence.** Sans forcer l’ordre, aucun clic perdu en 267 essais, jusqu’à huit pages en parallèle et un processeur ralenti six fois. Les 2 échecs sur 16 d’origine viennent donc plus probablement de l’outil.

**Écarts qui restent**

- **Visiteurs** : ils ne peuvent pas écrire en privé, la table des notes étant liée aux comptes. Un visiteur contributeur voit « Votre contribution reprend à la fin » ; un visiteur en lecture seule n’est pas prévenu. Aucun ne voit les contours.
- **Post-it seulement** : textes, formes, images et collage d’un tableau de données attendent la fin. Ce qui existait avant reste commun et modifiable.
- **Petit groupe** : à deux, un contour désigne forcément l’autre personne. L’heure d’apparition et une taille inhabituelle sont aussi des indices. « Révéler les miens » regroupe les post-it d’une personne ; l’écran le dit.
- **Base et sauvegardes** : une note y reste liée au compte de son auteur, même après une révélation sans auteurs. Le délier demanderait un changement de schéma.
- **Limites** : 20 post-it en attente par personne, 200 par manche, 1 000 caractères. Contours relus toutes les trois secondes. Pas de sélection multiple de ses post-it privés.
- **Zone en grille ou verrouillée** : le post-it révélé est posé dessus, sans rejoindre la zone.
- **Retour à l’image précédente** : terminer le mode privé avant. Sinon elle montre le texte normalement, précédé de 10 caractères sans dessin (vérifié au pixel près dans Chromium, pas dans Firefox ni Safari), et publie un post-it jaune 188 × 160 sans le style ; un texte proche de 1 000 caractères peut y être refusé à la modification. L’image elle-même n’a pas été lancée.
- **Page restée ouverte pendant la mise à jour** : son post-it commun est refusé pendant la manche, avec l’invitation à recharger.
- **Référence** : la page d’aide de Mural sur le mode privé refuse la lecture automatique (401) ; la référence est celle du dépôt.
