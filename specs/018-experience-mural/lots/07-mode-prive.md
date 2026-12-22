# Lot 07 · Mode privé sur le canevas

**But.** [Référence, section 9, Mode privé](../reference-mural.md#9-animation). Tâche T16. Après le lot 06.

**Choix technique** ([plan](../plan.md), choix 6) : garder la manche privée de `server/private-workshop.mjs`. Chacun écrit sa note sur son propre canevas ; les autres ne reçoivent qu’un contour, jamais le texte. Le style tient dans le champ `text` par une enveloppe compacte introduite par un caractère de contrôle que l’utilisateur ne peut pas saisir ; texte simple quand le style est celui par défaut. Aucun changement de schéma.

**Repères.** 200 notes par manche, 20 par auteur, 1 000 caractères. La révélation publie des post-it 188 × 160 : les aligner sur le carré 160 (`server/private-workshop.mjs`, `server/frame-stages.mjs`, `server/board-note-grants.mjs`).

**À vérifier d’abord.** Aucun navigateur ne doit recevoir le texte d’un autre avant la révélation : test sur les messages réseau, pas sur l’écran.

**Résultat.** Livré le 22 décembre 2026. Code : `src/facilitation/` (`use-private-mode.ts`, `PrivateNotes`, `PrivateBar`, `PrivateNotice`), `server/private-workshop.mjs`, `server/private-note-style.mjs`. Menaces : TM-048.

- **Lancer** : « Animer › Mode privé » : afficher les auteurs à la fin, laisser les autres éditeurs terminer, laisser chacun révéler avant la fin.
- **Écrire** : chacun pose ses post-it sur le tableau avec l’outil, le raccourci, le collage ou « Post-it en série ». Déplacer, agrandir, colorer, changer de format, dupliquer, annuler. « Mes post-it en liste » sert au clavier, au lecteur d’écran et au téléphone.
- **Voir** : les autres post-it sont des contours gris, placés à dix unités près, sans texte, couleur, forme ni auteur. Une barre noire donne le nombre et l’état ; elle prend la place de celle d’un vote terminé, puis la rend.
- **Révéler** : confirmation, puis tout apparaît ensemble, dans la zone qui entoure chaque post-it. Les post-it révélés font 160 × 160 par défaut.
- **Ne rien perdre** : l’envoi reprend seul après une coupure. Ce qui n’a pas pu partir avant la fin est rendu à son auteur, à copier, jamais publié à sa place ; le message reste pendant la manche suivante et retient le départ du tableau. Un retrait arrivé trop tard est signalé. Lancer une manche n’efface aucune saisie en cours : post-it commun, cellule de tableau, texte d’un visiteur. Seul un texte mis en forme ne peut plus être enregistré (voir les écarts).

**Confidentialité vérifiée d’abord**, avec propriétaire, éditeur, lecteur et visiteur : messages réseau, API, historique, recherche, copie, archive, liste des tableaux (dernière personne active) et accueil. Quatre fuites possibles ont été fermées au serveur : le curseur, la vue et le laser de l’auteur ; un post-it commun envoyé par une page qui ignore la manche ; l’ordre d’écriture dans une révélation sans auteurs ; la place exacte, dont les décimales sont celles du curseur montré avec un nom avant la manche. Une page restée ouverte sous un autre compte est refusée.

**Contrôles sur le code final** (`9fae418`) : types et construction ; suite produit, 2 006 tests, 1 948 réussis, 0 échec, 58 ignorés par la suite ; 12 fichiers de parcours du lot, 137 réussis sur 137 : `private-workshop` (10), `cursor-chat`, `external-board-paste`, `workshop-tools`, `board-call`, `object-activity`, `canvas-context-menu`, `connector-step`, `board-plain-text`, `sticky-quick-actions`, `sticky-reactions`, `voting` (5) ; 27 fichiers voisins, 165 réussis, 0 échec, 1 ignoré par la suite, qui demande un ancien serveur : `activity-history`, `board-shell-guards`, `canvas-sticky-*`, `home`, `laser`, `sticky-batch`, `sticky-frame-drop`, `touch-editor-qualification`, `visitor-*` ; 10 fichiers de texte mis en forme et de tableaux, 45 réussis sur 45. Le reste de `tests/browser` n’a pas été joué avec ce lot.

Écrans regardés à 1440 px et 390 px, avec un animateur, un membre et un visiteur : vote, manche, révélation, coupure, texte rendu, retrait tardif, visiteur en pause.

**Contre-lecture** du 22 décembre 2026, par `enterprise-reviewer` et `enterprise-security-reviewer` : aucun constat bloquant, six importants, tous corrigés avec un test. Les parcours ajoutés échouent sans la correction qu’ils couvrent. Deux retouches n’ont pas de test : un ajout de post-it et d’autres objets refusé d’un bloc, et la barre du vote pendant une présentation.

- **Textes** : une frappe effacée par le lancement ; un post-it refusé qui disparaissait si la manche finissait aussitôt, ou qui revenait après avoir été supprimé ; un texte rendu caché par la manche suivante ; un refus tardif qui bloquait les envois suivants ; la première note perdue quand le clic précède la lecture de la manche ; « Post-it en série » et « Rétablir » qui pouvaient doubler les notes.
- **Confidentialité** : la place exacte et le compte de la page, ci-dessus. Pour le vote, le nombre de votants est exact sous trois, même si des objets sont supprimés, et l’avertissement paraît aussi avant de terminer un vote vide. Vote et mode privé s’excluent maintenant côté serveur dans les deux sens.

**Décidé par le propriétaire, 22 décembre 2026** : les notes en attente d’un compte suspendu par l’annuaire de l’entreprise ne sont pas effacées, elles paraissent à la fin. Celles d’un membre retiré, ou devenu lecteur, restent effacées. Comportement actuel conservé.

**Clics de vote perdus**, étudiés le 22 décembre 2026.

- **Défaut de l’application, corrigé.** Une lecture partie juste avant « Lancer le vote » pouvait répondre après lui et montrer la barre avant la réponse du lancement. La personne qui lance n’était pas encore en mode vote : ses clics atteignaient le canevas sans vote ni envoi. Elle y entre maintenant dès que la barre paraît, et la réponse tardive n’efface plus ses votes (`perform`, `src/facilitation/use-voting.ts`). Un parcours de `voting` impose cet ordre ; il échoue sans chaque moitié de la correction.
- **Outil d’essai.** `seed` envoie les objets un par un, et le tableau se cadre sur les premiers arrivés : trois cadrages différents en 30 essais, décalés de 0, 100 ou 200 px. En visant comme si la vue était centrée, 16 essais sur 30 perdent des clics ; en visant la position réelle, aucun sur 60.
- **Fréquence.** Sans forcer l’ordre, aucun clic perdu en 267 essais, jusqu’à huit pages en parallèle et un processeur ralenti six fois. Les 2 échecs sur 16 d’origine viennent donc plus probablement de l’outil.

**Écarts qui restent**

- **Visiteurs** : ils ne peuvent pas écrire en privé, la table des notes étant liée aux comptes. Un visiteur contributeur voit « Votre contribution reprend à la fin » ; un visiteur en lecture seule n’est pas prévenu. Aucun ne voit les contours.
- **Post-it seulement** : textes, formes, images et collage d’un tableau de données attendent la fin. Ce qui existait avant reste commun et modifiable.
- **Place** : dans une révélation sans auteurs, un post-it bouge de cinq unités au plus. Deux post-it qui tombent alors exactement au même endroit sont posés côte à côte.
- **Mise en forme** : suspendue pendant la manche. Un texte mis en forme en cours de frappe au lancement reste ouvert, à copier, sans pouvoir être enregistré.
- **Notes non envoyées** : gardées dans la page seulement. La recharger, ou se reconnecter après une session expirée, les perd.
- **Compte de la page** : une demande qui n’en annonce aucun reste acceptée, avec les droits de la session. Toutes les pages de Canevif l’annoncent.
- **Petit groupe** : à deux, un contour désigne forcément l’autre personne. L’heure d’apparition et une taille inhabituelle sont aussi des indices. « Révéler les miens » regroupe les post-it d’une personne ; l’écran le dit.
- **Base et sauvegardes** : une note y reste liée au compte de son auteur, même après une révélation sans auteurs. Le délier demanderait un changement de schéma.
- **Limites** : 20 post-it en attente par personne, 200 par manche, 1 000 caractères. Contours relus toutes les trois secondes. Pas de sélection multiple de ses post-it privés.
- **Zone en grille ou verrouillée** : le post-it révélé est posé dessus, sans rejoindre la zone.
- **Retour à l’image précédente** : terminer le mode privé avant. Sinon elle montre le texte normalement, précédé de 10 caractères sans dessin (vérifié au pixel près dans Chromium, pas dans Firefox ni Safari), et publie un post-it jaune 188 × 160 sans le style ; un texte proche de 1 000 caractères peut y être refusé à la modification. L’image elle-même n’a pas été lancée.
- **Page restée ouverte pendant la mise à jour** : son post-it commun est refusé pendant la manche, avec l’invitation à recharger.
- **Référence** : la page d’aide de Mural sur le mode privé refuse la lecture automatique (401) ; la référence est celle du dépôt.
