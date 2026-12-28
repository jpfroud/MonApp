# Lot 100 · T123 — Préparer la 1.0.3

**But.** Relire ensemble les lots 98 et 99, corriger, puis geler la 1.0.3 avec la rigueur de la [1.0.2](97-version-1-0-2.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Gelée sur `46bd670c`, prête au bouton du propriétaire dès que la tête de la PR nº 16 est verte et fusionnée.

## Relecture de `71273bfd..679a75ff`

Deux agents neufs en lecture seule, produit et sécurité. Aucun bloquant.

| Corrigé | Cause | Essai qui échoue sans le correctif |
|---|---|---|
| **Texte de cellule perdu** : trois cellules refusées d’affilée | La fenêtre des textes rendus ne comptait comme ouverte qu’au rendu suivant | `table-cell-text-bar` |
| **Tableau impossible à quitter**, sans croquis ouvert : droits changés pendant qu’un croquis remplaçait un texte | L’envoi abandonné ne prévenait personne ; la page l’attendait sans fin | `sketch-kept` |
| Croquis enregistré, réponse perdue, puis droits changés : la page le proposait encore, en double | Comparé au croquis d’ouverture seulement | `sketch-kept` |
| Manche sans auteurs : un croquis repris gardait l’encre et l’épaisseur du post-it, un texte repris son papier et sa taille | Seule la place était changée. Pour le texte, déjà dans la 1.0.2 | `sketch-kept`, `private-workshop` |
| Croquis devenu privé : le refus du serveur cachait le message qui le dit | Second message sur la même réponse | `sketch-kept` |
| Double-clic, puis clic dans le vide pendant un enregistrement : le raccourci suivant devenait un « texte non ajouté » | Rien de choisi passait pour la note demandée | `typing-burst` |
| « A private sticky note must be a sticky note or an object » | Traduction | – |

**Dit, pas empêché** : si un dessin privé était arrivé au serveur sans que la page le sache, le reposer le signe. Le message prévient : « Reposé, il portera votre nom. »

## Reste

- pnpm est fixé par sa version, sans empreinte dans le dépôt. Situation d’avant ce lot ; sa signature a été vérifiée au lot 99.
- Accès retiré pendant un croquis : la page se ferme avec un message ; pas d’essai propre.
- Une relecture humaine reste à faire, surtout le mode privé.

Un troisième agent a relu ces corrections : aucun bloquant, un important corrigé (motif faux quand les droits changent), deux mineurs corrigés. Laissé : « Rétablir » ferme une cellule vide même s’il n’y a rien à rétablir, comme « Annuler » le faisait déjà.

## Bancs, graines nouvelles

- **Croquis au hasard**, banc nouveau : `sketch-storm`. Deux personnes, manche avec ou sans auteurs, coupure, lenteur, post-it changé ailleurs, doigt encore posé. Règle : chaque trait se retrouve une fois et une seule, et aucun ne se montre pendant la manche. Graines 3101, 3202 et 3203 en entier, 38 croquis, avant les dernières corrections : aucune perte, aucun double. Version courte, dans la suite, sur le code corrigé et sous les trois moteurs : réussie.
- **Gestes au hasard**, avec l’option nouvelle `--outils`, qui glisse des outils depuis la barre et insiste sur annuler et rétablir : aucun outil resté collé, aucune page figée. 32 parcours sous Chromium, puis 16 sous Firefox et WebKit, ces derniers sans écart. Un défaut corrigé : dans une cellule vide, « Rétablir » au clavier ne faisait rien, sans message (`table-cells`).
- **À plusieurs**, quatre pages, deux pods, trente tours : graines 1101 à 1110, puis 1111 à 1114 tournées vers annuler et rétablir. Douze sans défaut. **1101 et 1102** : une page rechargée en plein mauvais réseau ne s’est pas rouverte dans le temps donné par le banc. Rejouée seule, 1101 passe ; 1102 recommence, chez une autre personne : ses fichiers sont coupés sans cesse, et la page finit sur « Canevif tarde à s’ouvrir. Patientez un peu, puis rechargez la page. », comme prévu. Le banc ne recharge plus ensuite : les textes tapés juste avant n’ont donc pas pu être vérifiés sur cette page. Aucune erreur dans la page, aucune écriture reçue perdue.

### Causes établies ensuite

| Graine | Cause | Corrigé | Essai qui échoue sans le correctif |
|---|---|---|---|
| **3107** : le texte d’une note manque après tout annuler, tout rétablir | Annuler une copie mise en forme reclassait par numéro la pile « Rétablir », qui se lit dans l’ordre des annulations : le texte revenait avant sa note, et se faisait refuser | Seule la pile « Annuler » se classe | `history-after-return` |
| **3108** : un nœud de carte mentale garde une taille trop grande | Police agrandie, puis texte allongé, puis annulés : la taille se recalculait avec la police agrandie | Le nœud retient la taille qu’il avait avec chaque texte | `mind-map-chosen-size` |
| **3112** : place et taille fausses autour d’un tableau rangé dans une cellule | L’ajustement automatique du tableau s’enregistre après le geste suivant, puis se classait avant lui, avec des valeurs prises après lui | Il garde sa date si ce geste a touché la même chose | `history-sequel.test` |

Les trois étaient déjà dans la 1.0.2. Rejouées après correction : 3107 quatre fois, 3108 trois fois, 3112 huit fois, sans écart. Graines neuves 3301 à 3310, avec et sans objets : 20 sur 20.

**1102.** Le banc recharge maintenant comme une personne, autant de fois qu’il faut, puis juge ce que la page a gardé : 1102 deux fois, 1115 et 1116, sans défaut. Le réseau du banc n’a pas de nouveau empêché la page de s’ouvrir pendant ces parties ; un essai exact le fait donc à coup sûr (`load-failure`) : un texte écrit pendant une coupure, une page impossible à rouvrir, puis le texte enregistré.

**« Canevif tarde à s’ouvrir » se répare seul** (`public/reprise.js`) : la page attend, demande au serveur s’il répond, puis se rouvre à la même adresse. L’attente double à chaque essai, pour ne pas tourner en rond. Si ce petit fichier manque lui aussi, il faut encore recharger à la main.

## Passe `52162137571`, code `7ae1d12c`

Un échec, WebKit : `released-object:109`. **Cause établie, l’application**, d’après les 191 images gardées par la trace : une seule sort sans le texte, à l’instant où le texte enregistré arrive. La page se disait « peinte » avant que le canevas ait pris les nouveaux objets ; si l’aperçu de la frappe se retirait entre les deux, une image sortait sans lui ni le texte. Déjà dans la 1.0.2, chez un membre comme chez un visiteur ; rien ne se perdait. L’essai nouveau sépare ces deux temps : 11 images sans texte avant la correction, aucune après, sous les trois moteurs.

## Relecture des causes et de la réouverture

Un agent neuf. Un bloquant, corrigé avant tout envoi : la page pouvait se recharger après avoir retiré le lien d’un visiteur de son adresse. Deux importants corrigés : une taille de nœud retenue à tort après un agrandissement à la main, et un script qui retardait la page. Trois mineurs corrigés : charge au retour du serveur, réouvertures sans fin, suite d’un post-it rendu par un tableau.

## Trouvailles des enquêtes, ajoutées par le pilotage

| Défaut | Correction | Essai rouge avant |
|---|---|---|
| **D1, texte perdu** : supprimer puis annuler pendant une coupure remettait la copie d’avant, sans ce qu’une autre personne y avait écrit | Une suppression jamais partie se retire de la file ; l’objet n’a pas bougé. Si elle est partie, la réponse perdue comprise, il est remis comme avant. Rétablir puis annuler rend la dernière version | `removal-undone-offline` |
| **G1** : fond d’un texte perdu en dupliquant le tableau | Il suit le tableau dupliqué, dans la table qui existe déjà : un pod en 1.0.2 le lit. **L’archive JSON ne l’a pas** : son format change dans la version suivante, avec l’enveloppe négociée de T021a | `text-background-copies.test` |
| **G23** : fond perdu en copiant le texte | Joint au presse-papiers, posé juste après la copie, annulé et rétabli avec elle | `text-background-copy` |
| **E4** : liste de vote d’un visiteur | Accordée à ce que montre son tableau | `visitor-covers` |

**Relecture neuve de ces corrections.** Un bloquant sur l’import des fonds, sans objet depuis que l’archive a été retirée de cette version. Un important : une suppression annulée ici mais déjà envoyée par un autre onglet du même compte perdait l’objet ; il est remis au retour, avec un essai. Deux mineurs corrigés sans essai propre : réouverture sans fin si le navigateur refuse d’écrire son compteur, rang d’un tableau remis devant ses objets. Ces corrections n’ont pas été relues à leur tour. Reste : la copie d’un texte **groupé** perd son fond, car le serveur ne pose un fond que sur un texte seul.

| Ajouts du soir | Correction | Essai rouge avant |
|---|---|---|
| **D22, D3, D23, D42** : annuler ou rétablir effaçait le texte, la place ou la mise en forme donnés depuis par une autre personne | Une seule garde, `overtaken-step.ts` : valeur actuelle comparée à celle que l’étape avait laissée, et seulement si quelqu’un d’autre a touché l’objet. L’étape se retire et la page le dit. Sur un verrou, elle attend | `undo-keeps-others` |
| **D37** : cellules écrites hors ligne, page fermée, puis refusées | Texte rendu à copier. Document et code aussi, sans essai propre | `offline-cells-reopened` |
| **E23** : fin de manche au milieu d’une phrase | La suite rejoint le texte rendu, jusqu’à une pause de 1,5 s | `private-workshop` |
| **E8** : objet commencé en privé, lâché après la manche | Gardé pour son auteur, qui choisit de le poser | `sketch-kept` |
| **Réponses du serveur** | Suivies jusqu’à leur fin, `response-progress.mjs` | `response-progress.test` |

**Grand passage à deux, Chromium, 163 fichiers, code d’avant `952cb87f`** : 1 287 verts, 9 rouges. Tous venaient de la nouvelle garde d’annulation, placée devant des refus plus précis que la page ou le serveur donnaient déjà. Elle laisse maintenant juger le serveur quand l’étape annonce ce qu’elle attend. Les neuf fichiers rejoués seuls sur le code corrigé, avec `undo-keeps-others` : 94 sur 94. **Le passage complet reste à refaire.**

**Relecture de sécurité, agent neuf, sur `99b14973`.** Un bloquant et deux importants dans la première garde des réponses : réécrite, avec un essai pour chacun. Deux importants corrigés : document hors ligne revenu pendant une manche (sans essai propre), mise en forme d’une autre personne perdue en annulant une création (essai). **Rien de ce qui suit ce commit n’a été relu.**

**Relectures neuves de `db2253aa`, deux agents.** Aucun bloquant dans l’historique et le mode privé, un dans le suivi des réponses. Corrigés, avec un essai rouge avant pour ceux marqués *.

| Constat | Correction |
|---|---|
| Suivi des réponses : place rendue sans la mémoire, demandes enchaînées servies quand même, lecteur lent coupé avant un muet, adresse écrite autrement | La connexion entière se ferme, et sa fin rend tout ; huit demandes enchaînées au plus ; seules les lectures arrêtées ou sous 8 Kio/s laissent leur place. Dix essais |
| Annuler écrasait la taille donnée par une autre personne à une zone | La taille se compare ici, la place par le serveur (`overtaken-step.test`) |
| Supprimé, remis, supprimé de nouveau hors ligne : l’objet revenait * | La dernière demande compte (`removal-undone-offline`) |
| Verrou posé pendant ma coupure ignoré *, mise en forme ajoutée pendant ma coupure effacée | Lus dans la différence au retour (`undo-keeps-others`) ; la mise en forme n’a pas d’essai propre |
| Post-it d’une grille décalé par un autre : annulation refusée à tort | La place donnée par la grille ne compte plus. Sans essai propre |
| Droit retiré pendant une coupure : traits perdus sans un mot * | La page le dit |
| Fin de manche : collage, note tirée, cellule | Le collage rejoint le texte rendu, la note vide n’est pas posée, la cellule revient. Sans essai propre |

**Demandes reçues tard.** **E52, E36, E45** * : `unasked-close.ts`, une seule règle. Après une lettre tapée dans un champ, si le champ se ferme sans Échap, Tab, Entrée ni clic, les touches ne vont nulle part jusqu’à une pause de 700 ms. Le brouillon d’un commentaire reçoit la suite. **« Texte non ajouté »** * : bouton seulement. **G94** * : date tapée. **Banc lent** : deux paquets pouvaient se croiser et casser TLS ; les graines d’avant prouvent la tenue aux coupures et aux serveurs figés, pas à la lenteur. **D26** : pas fait, la suppression en retard demande que le serveur sache quel état elle visait.

**Relecture du second passage, agent neuf, sur `a01c70f6`.** Aucun bloquant, cinq importants. Corrigés : la suite d’une phrase était recueillie après les écouteurs du tableau, donc une lettre pouvait encore s’écrire dans l’objet choisi, elle l’est maintenant dans le premier écouteur ; lettre tenue avalée ; date choisie au calendrier après une frappe ; « Texte copié » affiché pour un texte pas encore copié. **Laissé** : hors ligne, je supprime puis j’annule, et quelqu’un retire l’objet entre-temps : il revient. Rien ne se perd. `board-document-merge:185`, rouge dû à D37 : corrigé. **Ces dernières corrections n’ont pas été relues.**

**Grand passage à plusieurs, 388 fichiers, Chromium, code `db2253aa`** : 1 949 verts, 2 rouges. `board-document-merge:185`, ci-dessus. `snow:289` : le réseau revenait pendant que le chargement échouait, et la page manquait le signal ; corrigé dans la page, essai rouge avant.

**Relecture finale, agent neuf, sur `ef6c282a`** : aucun bloquant ni important. Corrigé : relâchement de touche retenu après Cmd+lettre. Laissé : si une présentation s’ouvre pendant une manche privée, quelques lettres tapées à cet instant ne sont pas rendues. À mesurer : une lecture régulière sous 11 Ko/s environ pourrait être coupée après deux minutes, c’est un calcul.

**Effet de bord de la règle des 700 ms**, signalé par le lot 102 : `comment-preview:95`. Aller à un bouton sans fermer le champ, comme un lecteur d’écran, puis Entrée : la touche était avalée. La règle ne joue plus que si le champ est vraiment fermé.

**Un essai par cas de D22** : dupliquer, copier, tirer avec Alt, texte et liste collés, couper-coller, cent post-it, CSV, carte mentale, connecteur nommé, image remplacée deux fois. Sur `f9c0c06d`, 16 des 18 essais d’`undo-keeps-others` sont rouges ; ici, tous verts, trois moteurs. **Champ fermé** : aussi étape masquée, activité close, objet verrouillé ou supprimé, trois moteurs.

**Rouges de la passe 52180232784 (`a01c70f6`), causes établies.**

| Rouge | Cause | Suite |
|---|---|---|
| `grid-note-return:84` | La garde d’annulation prenait le rangement automatique pour le travail d’un autre | Dans une zone, une grille, un planificateur ou une carte mentale, la place seule ne compte pas quand l’étape retire l’objet |
| `comment-preview:95`, `table-kanban:284`, `together-accidents:262` | La règle des 700 ms avalait une touche après un champ quitté, pas fermé | Un champ encore ouvert quand le clavier le quitte lève la règle |
| `removal-undone-offline:81`, WebKit | La seconde suppression, confirmée très vite, laissait l’objet noté « à remettre » | Une nouvelle suppression efface cette note |
| `board-facilitators:279` | L’essai fermait « Texte non ajouté » par Échap | Fermée par son bouton ; Échap est essayé sans effet |
| `voting:511`, WebKit | L’essai ouvrait un second vote sans attendre la fin du premier | Il l’attend |
| `access-matrix` | Adresse écrite sans sa barre finale | Corrigée |

**Suite produit entière, en local** : 3 889 essais réussis. Les autres rouges, `note-clusters`, `note-cluster-large-receipt`, `oidc` et `pod-trials`, venaient d’une machine surchargée : verts rejoués seuls. Les cinq écarts sur des tournures propres à SQLite sont attendus et listés par la suite.

**Deux intermittents signalés par les lots 101 et 102, causes établies.** `undo-keeps-others`, « agrandi », WebKit : la copie était enregistrée, mais sa réponse s’était perdue dans la coupure ; la page ne voyait pas que quelqu’un l’avait changée, et l’annulation la retirait. Corrigé dans la page, avec un essai qui échoue à chaque fois sans la correction ; 42 sur 42 sous WebKit. `unasked-close`, lettre tenue, Firefox : l’agrandissement de X s’affiche puis disparaît dès les premières millisecondes, déjà sur `f9c0c06d` (5 fois sur 12). Rien ne se perd ; pour la version suivante. L’essai juge la même règle avec C, le connecteur : 25 sur 25.

**Bancs de nuit sur `48da994b`.** À plusieurs, annuler et rétablir sans cesse : 2301 à 2306 ; ordinaire : 2311 à 2316 ; 0 défaut. À deux au hasard, 4201 à 4212 : un rouge, **4201**, dû au banc, qui lisait l’historique pendant que la page enregistrait encore ; il attend maintenant. Croquis, 51 à 56 : un vrai défaut, **54**. Le post-it change à l’instant où le doigt se lève : le trait en cours était jeté. Corrigé, essai `sketch-kept` rouge sans la correction, vert sous trois moteurs ; 54 rejouée huit fois, verte. Sur le code corrigé : croquis 61 à 68 et hasard 4301 à 4308, 0 défaut.

**Passe 52198662790, `48da994b`, entièrement verte** sous les trois moteurs.

**Correctif du lot 103** : image ou CSV préparés pendant une manche et prêts après elle, gardés pour leur auteur (`private-objects`).

**Graines neuves, 0 défaut** : à plusieurs sur le banc lent corrigé, 2201 à 2212 ; à deux au hasard, 4101 à 4110, tableau vide et 30 objets.

**Reste.** Autre onglet du même compte : annuler ici une création efface ce qu’on y a ajouté là-bas. Verrou qu’on ne peut pas lever : il arrête aussi les annulations plus anciennes. Suppression faite hors ligne sur un objet changé entre-temps : elle part quand même. Vérification de la révision par le serveur lui-même : elle change le protocole, donc version suivante. Un tableau lourd à 1 Mbit/s et 120 vraies pages derrière une adresse : essayés en petit seulement. TM-005 et TM-071 ne parlent pas encore de la garde des réponses.

**E7, pas fait.** Garder les textes privés d’un membre passé en lecture contredirait la décision du propriétaire du 22 décembre 2026 ([lot 07](07-mode-prive.md)) : il doit la changer lui-même.

**Pas regardé** : le fond des textes dans les versions enregistrées d’un tableau. `server/versions.mjs` n’en parle pas.

## Faille CVE-2026-155333, `vim` de l’image PostgreSQL

Hors d’EXC-07. **Acceptée par le propriétaire, par écrit, le 27 décembre 2026** : [EXC-08](../../../docs/security/controls.md#exceptions), pour elle seule.

- **Dans l’image** : `vim-minimal` et `vim-data` 9.1.083-26. Un programme, `/usr/bin/vi`, avec ses noms `ex`, `rvi`, `rview` et le script `view`.
- **Le code fautif n’y est pas** : la faille est dans `ft.vim`, d’après l’avis de l’éditeur. L’image n’a ni ce fichier, ni `filetype.vim`, et son `vi` est compilé sans le langage de `vim` (`-eval`). Essayé avec un dossier au nom piégé, sans réseau : rien ne s’exécute.
- **Qui peut lancer `vi`** : seule une personne qui ouvre déjà un terminal dans le conteneur. Rien ne le lance dans nos scripts ni dans ceux de l’image ; en service, seuls les processus de PostgreSQL tournent.
- **À travers Canevif : aucun chemin trouvé.** Aucun compte de la base n’a le droit de lancer un programme, et Canevif n’en demande aucun.
- **Le neutraliser sans changer d’image** : possible en montant `/dev/null` sur `/usr/bin/vi`. Essayé avec Docker : PostgreSQL démarre, les cinq commandes sont refusées. Sur Kubernetes, un fichier vide monté de la même façon : pas essayé. L’alerte resterait affichée, car le paquet reste dans l’image. Le retirer vraiment demande notre propre image.

## Page de la version, à recopier au gel

**Mise à jour conseillée à tous.** Un croquis ou un texte de cellule ne se perd plus. PostgreSQL ne change pas.

- **Croquis de post-it** : si le mode privé commence, vos traits deviennent des dessins privés ; si la liaison tombe, la page les garde et propose de les poser.
- **Tableau de cellules** : plusieurs textes refusés à la suite reviennent tous. « Rétablir » marche aussi dans une cellule vide.
- **Mode privé sans auteurs** : un texte ou un croquis repris prend un papier et une encre ordinaires.
- **Rétablir** : une copie dont on a changé le type revient dans ce type.
- **Mots** : « post-it » partout en français, « sticky note » partout en anglais.

À retirer de la page de la 1.0.2 : « Se perd encore : les traits d’un croquis ». À ajouter : CVE-2026-155333, acceptée (EXC-08), donc 18 failles pour l’image PostgreSQL, 17 hautes et une critique.

## Gel, `46bd670c`

- Passe `52205603294`, **verte entière du premier coup** : 3 084 parcours sous Chromium, 3 044 sous Firefox, 3 046 sous WebKit ; serveur, 4 001 réussis et cinq écarts attendus.
- Image `sha256:bf695a6558a116c378ae9ac7d64d916d3ede160e40369a573e17ddcf3f451a4c`, passe `52212424642`.
- **Failles.** CVE-2026-146838 seule, couverte par EXC-06. L’image de PostgreSQL n’a pas changé : EXC-07 et EXC-08 s’appliquent telles quelles.

| Depuis | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| 1.0.2, ligne à coller, retour et reprise | Réussi | Réussi | Réussi, 0 refus |
| 1.0.2, `-MettreAJour`, retour et reprise | Réussi | Réussi | Réussi, 0 refus |
| 1.0.2, tables comparées à chaque passage | 211 identiques | 228 identiques | 228 identiques |
| Plus longue attente à la mise à jour | environ 15 s | 7 à 25 s | 0,2 s |
| 1.0.0, `-MettreAJour`, retour et reprise | Réussi | – | – |

Aussi réussis : installation neuve, page restée ouverte pendant la mise à jour et le retour, clic droit, HTTPS, lien visiteur sous connexion d’organisation imitée, commandes OpenShift imitées.

**Renommage.** Corrigé le 28 décembre 2026 : à la mise en ligne, seule la redirection du **téléchargement** avait été vue sur le vrai GitHub, pas celle de l’API qui donne la liste des versions. Elle l’a été ensuite, sur un vrai Windows, par la [passe 52250633130](https://github.com/jpfroud/canevif/actions/runs/52250633130) du [lot 123](123-version-1-0-4.md).

**Passe `52212428692`, tête `1c9dc296`**, qui ne change que `version.json` : un rouge, `link-cards:201`, Firefox. **Cause établie, l’essai** : il attendait un réseau calme, et Playwright manquait la fin d’une demande que la page avait bien reçue, en 20 ms. Revu 3 fois en local. Il attend maintenant la liaison et le contenu.

**Pas prouvé.** Vrai Windows avec Docker Desktop, vrai OpenShift, plusieurs nœuds, vrais Safari et téléphone. Depuis la 1.0.1 et les versions d’avant la 1.0.0, et 120 personnes avec pannes : pas rejoué. **Une relecture humaine reste à faire.**

**Pour la fusion** : **Create a merge commit**, jamais « Squash » : le bouton refuserait, le commit gelé n’étant plus dans l’histoire de `main`.
