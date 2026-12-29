# Lot 137 · Fin de l’accueil, des espaces, du partage et des commentaires (T160)

Version visée : 1.0.6. Suite de la [fiche 119](119-accueil-partage.md), dont le reste était la liste de ce lot. Source : enquêtes K, H, C et D du 27 décembre 2026 sur `7ae1d12c`. Les six choix sur les droits et le laser appartiennent au lot 131 et ne sont pas touchés. Aucun changement de schéma.

## Résultat

Les seize numéros ont été reproduits sur `173ab63d`. Les dix-sept essais neufs ou changés y échouent ; ils passent avec le lot.

| Numéro | Ce qui change | Essai |
|---|---|---|
| C59 | Un bloc de texte vidé, ou posé sans rien écrire, disparaît. « Annuler » rend celui qui avait un texte. « Tout remplacer » par rien retire les textes vidés, en une étape | `write-search-finish` |
| C56 | Écrire dans un objet au bord, ou en partie sous un volet, fait glisser la vue du strict nécessaire | `write-search-finish` |
| C57 | En mode privé, la recherche trouve aussi ses propres objets, à part, sans les compter ni les remplacer | `write-search-finish` |
| H97 | « Précédent » et « Suivant » passent d’une page de l’accueil à l’autre, recherche comprise | `home-share-finish` |
| H98 | Au retour d’un tableau, la liste reprend sa hauteur, par « Précédent » comme par le bouton | `home-share-finish` |
| H99 | « Réessayer » refait le geste refusé : étoile d’un tableau, d’un salon ou d’une sélection, déconnexion | `home-share-finish` |
| K4 | Un compte sans accès n’est plus envoyé vers « Tableau introuvable » : son nom est prérempli en visiteur, et la page propose de demander un accès. « Entrer avec mon compte » reste si l’accès général l’accepte | `board-sharing-secure` |
| K73 | « Précédent », après ce détour, retrouve le lien au lieu de l’annoncer expiré | `board-sharing-secure` |
| K56 | Une personne désactivée dans un espace le lit sous « Tableau introuvable » et demande sa réactivation. Même page que le tableau existe ou non | `home-share-finish` |
| K19 | « Actifs » et « Archivés » dans un salon | `home-share-finish`, `home-finish` |
| K20 | Résultats par espace et par propriétaire, contenus compris ; changer d’espace garde la recherche | `home-share-finish`, `home-finish` |
| K51 | Inviter dans un espace : jusqu’à vingt adresses, un lien chacune, à copier d’un coup ou à envoyer de sa messagerie | `home-share-finish` |
| K52 | Le nom d’un espace se change dans « Vue d’ensemble », par qui l’administre | `home-share-finish`, `home-finish` |
| K23 | « Demander à modifier », près de « Lecture seule », pour un visiteur en lecture | `home-share-finish` |
| K39 | Le menu … d’un salon, sur sa tuile | `home-share-finish` |
| K55 | « Voir mes espaces » toujours offert | `home-share-finish` |
| D11 | Présentation et groupes d’atelier portent aussitôt le nouveau nom de qui les mène | `home-share-finish`, `breakout-frames` |
| Lot 132 | Un vieux fil résolu, jamais ouvert, ne paraît plus « Non lu » après la mise à jour. Une réponse reçue juste avant la reprise compte aussi comme lue, une seule fois | `comment-old-resolved`, `comment-reads` |
| Lot 130 | Un visiteur écrit un commentaire quand le fil se ferme sans lui (post-it supprimé, contribution arrêtée, lien retiré) : la suite rejoint son commentaire au lieu de devenir un raccourci. Un commentaire par fil : en commencer un autre n’efface plus le premier | `unasked-close` |

La fiche 119 ne diffère de la consigne sur aucun numéro.

## Décisions prises en autonomie

| Choix | Autre option | Pourquoi, et comment revenir |
|---|---|---|
| H97 : la page de l’accueil est gardée dans l’état de l’historique, pas dans l’adresse | Un fragment par page, comme le proposait l’enquête | Une recherche ou un salon n’apparaît ni dans l’adresse ni dans un lien copié. Retour : `home-history.ts` |
| K4 : le nom du compte est prérempli, modifiable, avec un avatar de visiteur | Le laisser vide | Comme Mural ; rien ne part avant « Entrer en visiteur » |
| K19 : chacun ne voit que ses propres archives | Montrer celles de tous les membres | Changer qui voit un tableau archivé est un droit : au propriétaire |
| K20 : « Propriétaire » liste les personnes dans le menu existant, partout où il paraît | Un second filtre | Un seul réglage pour une seule question |
| K51 : l’adresse reste dans la page, le serveur ne la reçoit pas | L’enregistrer avec l’invitation | Demanderait un changement de schéma. Un lien pour plusieurs personnes reste au propriétaire |
| K52 : propriétaire et administrateurs | Propriétaire seul | Comme le nom d’un salon |
| C59 : un texte vidé depuis le volet Propriétés reste | Le retirer aussi | On vide souvent ce champ avant d’y retaper |
| C57 : liste à part | Tout mêler | « Remplacer » et « Tout sélectionner » ne savent pas agir sur un objet privé |

## Relectures

Relecture générale : aucun bloquant, deux importants et neuf mineurs, tous traités.

- Vider un texte pendant qu’une autre personne y écrit : le retrait ne part plus si le texte a changé ou si quelqu’un y tape. Quand la page ne le sait pas encore, le serveur garde l’objet (`seen-writes.mjs`) : essai à deux, sous les trois moteurs.
- Après une invitation, l’espace rejoint s’ouvre une seule fois, et « Précédent » rend la page quittée.
- Mineurs : liaisons posées avant un retrait par remplacement, texte mis en forme gardé si son retrait ne peut pas s’annuler, filtre d’espace gardé avec la recherche, filtre disparu remis à « tous », bouton « Actifs » toujours là, compte exact des objets privés, nom d’espace en cours de frappe gardé, liens préparés gardés avec leur rôle, panne de lecture du compte distinguée.

Seconde relecture, sur ces corrections : un important et six mineurs, tous traités. Une entrée de visiteur rendue par le cache du navigateur garde son lien, sauf après une déconnexion ou dix minutes ; un lien oublié le dit ; un nom vidé exprès le reste ; une seconde invitation rouvre l’espace ; le statut choisi reste quand la recherche change d’espace ; « Rétablir » repose les liaisons d’un remplacement.

Relecture de sécurité : ni critique ni élevé, deux moyens, cinq faibles.

- Lien visiteur gardé pour « Précédent » : dix minutes au plus, et plus rien après une déconnexion, quel que soit l’onglet.
- Nom du compte prérempli : gardé, comme Mural et comme demandé. La page dit d’où il vient et comment entrer sans le montrer. Retenu par délégation (A-137.1), à revoir par le propriétaire.
- Texte cherché : en mémoire seulement, plus dans l’historique du navigateur.
- Acceptés et notés dans TM-062, TM-063 et TM-072 : question « ce compte peut-il entrer ? » sans trace, lien d’invitation dans un message ouvert par le navigateur, ancien nom d’un espace absent du journal, faute de place en base.

## Reste

- Quitter l’entrée d’un visiteur par une autre adresse, dans un navigateur qui ne garde pas la page, perd toujours le lien, comme avant : un essai du dépôt interdit de le garder dès l’arrivée. Il faut rouvrir le lien reçu.
- Un visiteur qui vide un bloc de texte le laisse encore invisible : sa page ne retire que ce que son lien permet, par une autre commande.

- Avatar du compte pour un visiteur connecté (K4) : il garde l’animal des visiteurs.
- K51 : les invitations déjà prêtes restent anonymes dans la liste d’attente, faute de place en base pour l’adresse.

## Réunion avec les autres lots de la 1.0.6

- Texte vidé : le lot 127 retire un texte posé puis refermé sans rien écrire ; celui-ci, un texte écrit puis vidé. Un lien ou un fond, qui le laissent visible, le font rester.
- Déconnexion : l’oubli des recherches et des liens gardés rejoint celui des traces du compte (lot 135), donc vaut aussi quand un autre compte ferme la session.
- Visiteur : « Revenir au tableau » (jusqu’à huit liens) et l’oubli du lien gardé vivent ensemble ; oublié, il ne se propose plus.

## Contrôles

- Preuve rouge : les dix-sept essais de la première tranche échouent sur `173ab63d`. Les essais ajoutés après les relectures n’ont pas été joués sans leurs corrections.
- Suite produit entière avant les relectures : 4 229 essais, 21 échecs. Quatre échecs attendus de PostgreSQL ou du pont ; cinq dus au lot, corrigés (route à ranger, nom du propriétaire dans la liste, vocabulaire) ; les autres, dus à la charge, passent rejoués seuls. Non rejouée en entier ensuite ; les fichiers touchés le sont.
- Parcours Chromium : 484 dans 66 fichiers après la première tranche, un échec (`private-workshop:882`), passé trois fois sur trois rejoué, avec et sans le lot. 218 sur 218 dans 27 fichiers après les premières corrections.
- Après fusion de la 1.0.5 (`1fe58579`) : huit fichiers sous les trois moteurs, 221 sur 222. L’échec, `home:194` sous Firefox, passe six fois sur six rejoué seul.
- `languages-visitors:19` sous WebKit chargé : défaut de l’essai, pas du produit. Le service worker, installé assez tôt, répondait à la demande que l’essai devait retenir. Reproduit 6 fois sur 18 sous charge ; bloqué, 18 sur 18 sous la même charge.
- Écrans regardés à 1440 et 390 px : salons, archivés, résultats de recherche, nom d’espace, invitation par adresses. Pas la demande de modification d’un visiteur.
- Fil résolu : essai rouge puis vert sous les trois moteurs, avec les trois parcours de commentaires voisins, 28 sur 28 par moteur, sur la branche réunie à `366fff45`.
- Commentaire d’un visiteur : cause établie par le lot 130, une touche arrivée plus de 700 ms après la précédente. L’essai neuf attend 900 ms : rouge à coup sûr avant, vert après, trois moteurs. Celui des deux fils l’est aussi, rouge vu sous Chromium. Sous la charge du lot 130, `unasked-close:72` passe 12 fois sur 12 sous WebKit ; à 8 échecs sur 50 avant, cela ne suffit pas à le prouver seul.
- Relecture neuve de ces deux derniers points : un bloquant (commentaire effacé par le suivant, défaut ancien), un important et cinq mineurs, tous traités. Une saisie par accent composé ou clavier de téléphone n’est pas recueillie après la fermeture.
- Avant l’envoi, réuni avec `7aa50104` (lots jusqu’au 130, puis 138) : douze fichiers sous les trois moteurs, 303 parcours passés sur 306, puis douze voisins, 279 sur 279. Les trois échecs, sous WebKit chargé, sont des délais dépassés (`board-sharing-secure:190`, `visitor-note-comments:211` à deux tailles) ; `visitor-note-comments:211` échoue aussi sur la tête de la branche sans ce lot, et tous passent deux fois sur deux des deux côtés sans la charge. Le lot 131 n’est pas encore sur la branche.
