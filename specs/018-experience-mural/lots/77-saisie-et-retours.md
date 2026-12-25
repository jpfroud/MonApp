# Lot 77 · Saisie sûre, vues privées, suite reliée au clavier

**But.** Traiter les échecs intermittents vus en CI comme de vrais défauts, fermer les deux points mineurs de sécurité notés au [gel de la huitième](04-preversion.md), et lever la limite du [lot 70](70-retours-septieme.md) : créer l’objet suivant, relié, sans souris. Les retours du propriétaire sur la huitième préversion (52b40a9d) passent en premier dès qu’ils arrivent ; aucun n’est arrivé à ce jour.

## Résultat

Écrit le 25 décembre 2026.

### 1. Défauts intermittents

Les traces gardées par les deux passes donnent la cause des trois. Aucun n’est propre à Firefox : les deux premiers se reproduisent à coup sûr sous Chromium.

| Vu en CI | Cause | Correction |
|---|---|---|
| Passe 51693525026, « noteéchéance » dans la première cellule | **Produit.** Tab enregistre « note » en demandant au serveur les colonnes du tableau. Si le serveur n’a pas encore reçu le tableau, il répond « Grille introuvable ». La page y voyait un refus : elle rouvrait la première cellule et la suite s’y écrivait | L’enregistrement attend que le tableau soit créé (`changeTable`) |
| Passe 51653224695, saisie perdue après une annulation | **Produit.** Après l’annulation d’une note vide, le serveur a répondu mais l’image suivante n’est pas encore peinte. La touche « N » s’écrivait dans la note déjà supprimée, puis « Texte non ajouté » s’ouvrait | Un objet retiré ne reçoit plus la frappe, même encore affiché (`awaitsRemoval`) |
| Passe 51693525026, écritures inattendues avec un ancien serveur | **Essai.** La trace montre les six écritures attendues, dans l’ordre. Playwright a annoncé les deux dernières après la lecture du serveur | L’essai attend ces six écritures, toujours exactement six. Même correction pour l’autre comptage du fichier |

**Trouvés en chemin.** Tableau dynamique : si la première lettre était tapée avant l’affichage du modèle choisi, le texte partait dans la dernière colonne au lieu de la première. La référence de la saisie était corrigée sans repeindre le champ, et la lettre suivante remettait l’ancienne (`TableCellLayer.tsx`). Défaut plus ancien que ce lot, rendu plus fréquent par la première correction.

Chez un visiteur, la touche tapée après l’annulation d’une note vide s’y écrivait pendant tout l’aller-retour. Corrigé, pour les seuls objets que l’annulation retire.

**Vue suivie qui semblait s’arrêter** (`live-fluidity`, passe 51713159012, « 7 7 1 0 1 7 6 »). **Essai.** Ni arrêt de la machine, ni effet du changement de taille : la main d’essai fait demi-tour toutes les secondes et la vue part toutes les 50 ms. Quand un demi-tour tombe au milieu de deux envois, leurs places sont presque les mêmes, et le trait droit qui les relie est plat pendant trois images. Un rejeu parfait, calculé, donne alors un rapport de 5 à 400 ; sur 24 gestes réels, presque toutes les images lentes tombent à moins de 60 ms d’un demi-tour. La mesure laisse désormais de côté les 75 ms autour de chacun. Seuils inchangés, et un essai produit vérifie qu’un arrêt de trois images entre deux demi-tours est toujours vu. En contrepartie, un à-coup pendant un demi-tour ne l’est plus.

**Corps lourd entre deux pods** (`pod-relay`, passe 51736268212, « WebSocket message timed out »). **Essai.** Ni lenteur ni retenue d’une page par une autre : la machine était trop rapide. L’essai écrit 150 fois sans attendre ; au-delà de 120 messages dans la seconde, le serveur ferme la page, comme voulu, et l’essai guettait 10 s une réponse qui ne pouvait plus venir. Au calme, l’échec se produit à chaque fois ; sous charge, jamais. L’essai écrit maintenant sous cette limite, délais inchangés, et l’erreur commune dit si la liaison a été fermée, et pourquoi. Le relais n’est pas touché.

**Vue du visiteur qui vote** (`visitor-stage`, passe 51736268212, WebKit). **Essai de ce lot.** Sa molette alternait à chaque coup : deux coups dans la même image s’annulaient, la vue ne bougeait pas et rien ne partait. Reproduit à chaque fois sous Chromium avec des images de 30 ms. Vingt coups vont maintenant dans un sens, puis dans l’autre.

### 2. Vues privées

- **Dernière vue.** Un onglet n’apprenait la déconnexion que si une vue existait déjà. Désormais, ouvrir un tableau crée la place ; sa disparition interdit toute écriture. Une vue écrite au même instant que le départ s’efface aussi.
- **Visiteur qui vote.** La vue qui attendait son tour est abandonnée quand il commence à voter. `server/live.mjs` n’est pas touché.

### 3. Suite reliée au clavier

`Alt` + `Maj` + une flèche crée le même objet, vide, de ce côté, relié et choisi : on recommence, ou on écrit. Mêmes règles, mêmes refus et même annulation que le clic sur un point, pour un membre et pour un visiteur. Pour un objet tourné, la flèche suit ce que l’on voit, au quart de tour près. Le raccourci figure dans la liste (`?`) et dans l’aide « Flèches et liens », en français et en anglais.

### 4. Identité prouvée de nouveau pendant un atelier

Défaut signalé par D3, reproduit : prouver de nouveau son identité d’organisation, depuis un autre onglet, comptait comme un départ voulu.

| Qui | Avant | Maintenant |
|---|---|---|
| Personne qui présente, guide la vue ou tient les groupes | Tout s’arrêtait pour tout le monde | Tout reste ; elle retrouve la main dans le même onglet |
| Personne qui suit, ou placée dans un groupe | Elle en sortait | Elle garde sa place |
| Personne qui écrit | Ses frappes se perdaient environ une seconde ; un titre de zone se fermait | Le champ reste ouvert ; ce qu’elle quitte pendant l’attente s’enregistre ensuite |

La place attend 30 s, comme après une coupure. Pendant ce temps, personne ne commande, et la pause reste posée. Les droits se relisent au retour : un droit retiré ou une déconnexion arrête la présentation. Une preuve **expirée** retire toujours l’accès, donc la place.

À plusieurs pods, l’autre pod fermait la page comme une session finie. Une annonce `renewed`, écrite avec le retrait de l’ancienne session, lui dit que la page revient. Elle porte l’empreinte d’une session déjà supprimée. La page patiente 6,5 s après la fermeture, au lieu d’1,2 s : le nouveau cookie peut attendre la confirmation d’un pod isolé, 5 s au plus.

### 5. Parcours de vote

Retour du propriétaire sur la huitième : page des résultats fermée, les voix disparaissaient des objets. Reproduit : 0 pastille chez l’animateur et chez le membre, 2 chez le visiteur. Il a ensuite filmé un vote complet dans Mural et demandé la même fluidité ; le relevé est dans la [référence](../reference-mural.md#9-animation).

**Cause.** Les totaux ne se posaient sur le tableau que par « Afficher sur le tableau ». Ils s’affichent maintenant d’eux-mêmes chez tous, après un rechargement et pour qui arrive plus tard (`use-shown-votes.ts`).

| Étape | Avant | Maintenant |
|---|---|---|
| Régler | Volet latéral, 3 votes par défaut | Fenêtre au centre, sans défiler, 1 vote par défaut, « Tout décocher » |
| Entrer dans le vote | L’animateur entrait sans invitation | Invitation à trois dessins pour tous, animateur compris |
| Voter | Barre flottante, outils toujours là | Bande pleine largeur, barre d’outils masquée, contour bleu au survol, pastille rouge |
| Terminer | 2 clics, toujours une confirmation | 1 clic à partir de trois votants ; une question à un ou deux (ADR-0003, point 6, rétabli au lot 04), si d’autres ont encore des votes, ou si leur nombre ne peut pas être lu |
| Résultats | Liste de textes | Objets sous leur vraie apparence, groupés par nombre de voix |
| Page fermée | Plus aucune voix chez l’animateur et le membre | Les voix restent, avec une bande : une puce par vote, « Résultats », « Masquer les votes » |
| Revoir les voix ensuite | 4 clics | 0 |

**Clics de l’animateur** pour un vote à une voix, d’« Animer » jusqu’aux voix lues sur le tableau : 14 avant, 8 maintenant. **Délais** mesurés en local sous Chromium à 1440 px : invitation 116 ms chez l’animateur et 106 ms de plus chez les autres, voix 49 ms, page des résultats 169 ms, 117 ms de plus chez les autres.

Les pastilles suivent un objet qu’on déplace, gardent leur taille de loin et restent pendant une présentation, sans la bande.

### 6. Laser des autres participants

Sous WebKit, il se dessinait environ 40 % aussi souvent que leur curseur. **Produit** : sans carte graphique, le navigateur recompose à chaque image le calque entier, aussi grand que l’écran. Ce calque ne couvre plus que ce qu’il montre, par cases de 128 px. Mesuré sous WebKit : laser de 45-52 à 75-96 images, curseur de 104 à 145. Seuil de l’essai inchangé.

Aucun gain quand 128 px ne tombent pas sur des pixels entiers (zoom du navigateur à 110 %), ni quand deux curseurs sont dans des coins opposés. Le gain sur un poste avec carte graphique n’est pas mesuré.

### 7. Une seule barre de défilement

Retour du propriétaire : la fenêtre « Modèles » montrait trois barres, et défilait vers une grande zone blanche. **Cause** : l’annonce pour lecteurs d’écran, en fin de liste, était placée hors de la zone qui défile ; elle se posait sous tous les modèles et allongeait la fenêtre. Nos essais masquaient les barres.

- **Modèles, réglages du tableau, actions** : titre et recherche fixes, la fenêtre ne défile plus. Les rayons n’ont une barre que s’ils ne tiennent pas (à partir de 1366 × 768 et moins haut).
- **Même cause ailleurs**, corrigée : boîte de réception, atelier, volets d’outils, propriétés, commentaires, volet IA, Kanban, notes de présentation.
- **Écran bas (780 px et moins)** : les listes d’une fenêtre se déplient, la fenêtre seule défile.
- **Essai général** (`window-scrollbars`) : ouvre chaque commande du tableau, l’accueil, le compte et l’administration, barres visibles, en 1920 × 910, 1366 × 768 et 1093 × 614 (zoom 125 %). 61 fenêtres et panneaux du tableau. Sans la correction, il relève 33 défauts.
- **Exceptions** : un champ de texte et la grille de l’éditeur de tableau gardent leur barre. **Supposé** pour la grille : dépliée, sa barre horizontale sortirait de l’écran.

### 8. Mettre à jour en une commande, pour la onzième

Retour du propriétaire sur la dixième : « Pourquoi il faut que je récupère un zip ? »

- **`-MettreAJour`**, dans `canevif.ps1` et `canevif-kubernetes.ps1` : trouve la dernière préversion contrôlée, la télécharge à côté, vérifie sa somme, la décompresse, puis relance l’installation. Avec Kubernetes, le script reconnaît seul une installation à plusieurs pods. Déjà à jour, il le dit et ne fait rien.
- **Une commande à coller**, la même pour Docker et Kubernetes, pour qui vient d’une version sans cette option. Elle est en premier dans le guide suivant et dans `page-preversion-suivante.md`, à reprendre au gel ; le ZIP à la main passe en second.
- Le code commun est dans `scripts/windows/mise-a-jour.ps1`, que le paquet de la préversion emporte.

## Décisions prises en autonomie

- **Mise à jour automatique : seulement une version contrôlée.** Le bouton pose une marque dans sa page. Une version « non contrôlée » n’est jamais prise, et son guide ne propose pas la commande. La dixième n’a pas cette marque : elle ne peut pas être prise ainsi, la onzième sera la première.
- **La plus récente se lit dans l’histoire du dépôt**, pas dans la date de mise en ligne : une version plus ancienne peut être publiée après.
- **Deux installations sur le même PC** : le script demande laquelle, au lieu de tout mettre à jour.
- **Un dossier du même nom, incomplet ou changé, reste tel quel** : la version va dans un dossier voisin, numéroté.

- **Touches.** Nous n’avons pas trouvé d’équivalent chez Mural, d’après une liste tierce et ancienne ; sa page officielle et celles de Miro refusent la lecture automatique. [draw.io](https://www.drawio.com/docs/reference/shortcuts/shortcut-clone-connect/) documente ce geste avec ces touches. Autre option : `Ctrl` + `Entrée`, comme FigJam, déjà pris par le menu de la sélection. Retour en arrière : retirer `linkByKeyboard` de `src/Canvas.tsx`.
- **Points de connexion masqués** : le raccourci marche quand même, le réglage ne retire que les points.
- **Vote, « Masquer »** : vaut pour soi seulement. **Supposé** : Mural ne le documente pas. Le choix tient au rechargement (navigateur d’un membre, onglet d’un visiteur), et un vote suivant se montre de nouveau.
- **Vote, question avant de terminer** s’il reste des votes aux autres. **Supposé** pour sa forme ; Mural prévient aussi.
- **Vote, image exportée** : sans les voix. **À décider** par le propriétaire.
- **Vote, page des résultats** : elle s’ouvre à la fin chez toutes les personnes présentes, votantes ou non, visiteurs et liens en lecture compris. Qui écrit garde son texte et trouve « Voir les résultats » dans la bande ; qui clique, tire, tape ou a un menu ouvert ne la voit qu’après 700 ms de calme, comme l’invitation au vote ; une présentation se termine d’abord. La fermer rend la vue et la sélection d’avant.
- **Secret du vote** : le nombre de votants compte les bulletins déposés et ne baisse plus quand un objet est supprimé, ce qui aurait dit qui l’avait choisi. L’avertissement à un ou deux votants est donc toujours dit dans la question de fin.
- **Annuler la pose d’un contenu pendant un vote** : refusé pour tout objet du vote, avec ou sans voix. Avant, seul un objet déjà choisi était refusé, ce qui révélait une voix. Le supprimer à la main reste possible.
- **Étape masquée** : un membre lit « Contenu masqué » dans la page des résultats et dans l’export CSV, et la liste de vote ne la propose plus.
- **Vote supprimé** : le précédent reprend sa place sur les objets. Supposé.
- **Vote, gardés de Canevif** : « Plus tard », « Revenir au tableau », le vote depuis une liste (clavier), le nom vide accepté, les zones non cochées (sinon un clic dans le vide voterait pour la zone), l’avertissement à un ou deux votants.
- **Export** : seul le CSV porte les voix, comme chez Mural ; une image du tableau ne les montre pas.

## Vérifications

- **Essais qui échouent sans la correction** : tableau sur liaison lente et note retirée (Chromium, Firefox), modèle de tableau dynamique et dernière vue après déconnexion (au moins Chromium et Firefox), note retirée chez un visiteur (Chromium). Celui du visiteur qui vote échoue sans elle 5 fois sur 5 sous Chromium et Firefox, 1 sur 5 sous WebKit. Tous passent avec, sous les trois moteurs.
- **Parcours** : 15 fichiers sur trois moteurs (tableaux, points de connexion, visiteur, dernière vue, carte mentale, aide et raccourcis) : Chromium 176 réussis ; Firefox 174 et 2 ignorés d’origine ; WebKit 172, 2 ignorés d’origine et 2 échecs. Le premier venait du nouvel essai du tableau dynamique, resserré puis rejoué : 8 sur 8 sous charge, fichier entier 15 sur 15 par moteur. Le second, `help-paths`, avait dépassé ses 120 s sur la machine chargée ; seul, il passe en 45 s.
- **Suite produit** : 3 633 essais, 3 570 réussis, 58 ignorés, 5 échecs qui sont les écarts attendus et documentés du passage à PostgreSQL.
- **Écrans** : liste des raccourcis à 1440 et 390 px, objet relié à 1440 px.

Relecture indépendante de sécurité : aucun défaut bloquant. Le point important, un garde-fou trop large chez le visiteur, est corrigé et essayé.

### Identité prouvée de nouveau

- **Échouent sans la correction** : trois essais serveur ; sous Chromium, le parcours avec le fournisseur d’identité d’essai et quatre parcours (frappe, cookie tardif).
- **Parcours sur trois moteurs** : `together-accidents` 19 sur 19 par moteur ; neuf fichiers voisins (saisie, tableaux, visiteurs, identité) 87 sur 87 par moteur.
- **Serveur et pods** : 214 essais lancés ensemble, 212 réussis, 1 ignoré d’origine, 1 échec. L’échec, la reprise d’un atelier de 120 personnes, a dépassé son attente ; joué seul, il réussit trois fois sur trois en 9 s, avec comme sans ce changement. Cause probable : la charge de la machine.
- **Relecture de sécurité indépendante** : aucun droit gagné. Cinq pertes de texte ou de mise en forme corrigées et essayées ; le reste figure dans les limites.
- **Essai corrigé en chemin** : la déconnexion volontaire ne vérifiait rien sous WebKit, où le service worker cachait la demande à l’essai.

### Vote et laser

- **Échoue sans la correction** : l’essai des voix qui restent, sous Chromium, Firefox et WebKit. Il couvre les trois rôles, la page fermée, le rechargement, l’arrivée tardive, masquer, le vote suivant et la suppression.
- **Trois moteurs** : `voting` (12 essais), visiteurs, aide, accidents à plusieurs, présence et menus. Tout passe, après correction de quatre essais : deux dépendaient de l’ordre d’arrivée, un visait une demande qui ne sert plus, et une lecture groupée d’images fait planter le Firefox de Playwright, pas la page.
- **Chromium seul, code final** : 14 fichiers voisins, 119 réussis, dont les deux langues, les commentaires, les présentations et les autres menus.
- **Laser** : `live-fluidity` et `laser`, 19 réussis sous WebKit, joués seuls. Avec trois fichiers en parallèle, l’essai du laser avait échoué une fois (39 images pour plus de 40).
- **Écrans regardés** : 1440 et 390 px, les trois rôles ; réglage à 1152 × 720 (1440 × 900 à 125 %), sans défilement.
- **Relectures indépendantes**, deux passes : deux défauts bloquants corrigés avant livraison. Terminer pouvait couper une personne arrivée juste après le vote de l’animateur ; l’image d’une zone pouvait montrer une étape masquée. Le menu « Vote » entièrement grisé ne se fermait pas avec Échap : corrigé aussi.

### Mettre à jour en une commande

- **PowerShell 7 sous Linux**, `docker` et `kubectl` imités, fausse publication locale : `tests/windows/canevif.mjs` 11 sur 11, `tests/kubernetes/windows/script.mjs` 7 sur 7, `preversion-button.test.mjs` 10 sur 10. Joués : à jour, somme fausse ou absente, réseau coupé, redirection étrangère, page sans marque, version plus ancienne publiée après, dossier et ZIP déjà là, commande du guide.
- **Vrai GitHub** : liste, ordre des versions, puis ZIP de la dixième téléchargé, vérifié et décompressé, sans l’installer. La commande à coller aussi, jusqu’au lancement.
- **Relecture de sécurité indépendante** : aucun contournement de la somme. Un défaut élevé (retour possible à une version plus ancienne) et trois moyens, corrigés et essayés.
- **Pas joués ici** : Windows PowerShell 5.1, que la CI joue avec les mêmes imitations ; un vrai Windows avec Docker Desktop ; un proxy d’entreprise.

## Limites

- **Mise à jour automatique** : la somme vient de la même page GitHub que le ZIP. Elle protège d’un fichier abîmé ou changé en route, pas d’un compte GitHub compromis. Un arrêt brutal pendant le téléchargement laisse un fichier `.partiel`, à effacer à la main. La commande à coller n’emploie pas le proxy réglé dans Windows : reste le ZIP à la main.

- Droit retiré, ou déconnexion avant le retour de la page, pendant que l’animateur renouvelle : la présentation reste affichée, sans pilote, 30 s au plus. Même règle qu’après une coupure (D5).
- Session fermée ailleurs pendant le renouvellement : le tableau déjà affiché reste visible 7 à 10 s, sans rien recevoir de nouveau ni pouvoir écrire. Accepté : les 6,5 s ne prolongent aucun droit côté serveur (relecture du lot 04).
- À plusieurs pods, si un pod constate la fin de la session avant d’avoir lu l’annonce (une relecture déjà en cours), la page demande de se reconnecter et la frappe en cours se perd. Aucun droit n’est gagné. Trouvé à la relecture, non reproduit.

- Si la création d’un tableau met plus de 8 secondes à arriver, la première cellule peut encore se rouvrir avec un message ; le texte est gardé.
- Un tableau déjà téléchargé qui s’ouvrirait juste après une déconnexion dans un autre onglet pourrait recréer la place des vues, jusqu’à la perte de session. Hypothèse de la relecture, non reproduite.
- Un visiteur n’entend pas « Objet relié créé », annoncé aux membres.

### Vote

- La bande ne nomme ni qui a lancé le vote, ni qui vote encore : le serveur ne donne qu’un nombre, pour ne suivre personne.
- Un lien en lecture seule relit la liste des votes toutes les 4 secondes : les voix du vote précédent s’effacent, et la page des résultats s’ouvre, avec ce retard. Il apprend seulement qu’un vote est ouvert, ni son nom ni un nombre. Environ 1 800 lectures par minute pour 120 liens en lecture, calculées et non mesurées.
- Un visiteur peut déduire qu’une étape masquée a reçu des voix, en comparant le nombre de votants pendant le vote au classement ; ni l’objet, ni le texte, ni une personne ne sont donnés. Les totaux du vote qu’il vient de suivre restent lisibles pendant un mode privé.
- Le serveur envoie encore aux membres le texte des étapes masquées, comme pour le tableau : c’est l’affichage qui les cache. Un objet masqué puis supprimé y retrouve le texte enregistré à la clôture.
- S’il n’y a qu’un objet votable, ou si tous les autres sont supprimés pendant le vote, chaque nouveau votant a forcément choisi celui-là : aucun code ne peut l’empêcher.
- Lien en lecture : une page de résultats rouverte pendant un vote se referme en 4 secondes ; un vote sans voix qui finit pendant une saisie ne propose pas de bouton. Ouverte par le menu, la page garde un vote supprimé jusqu’à sa fermeture.
- Qui rejoint pendant la seconde où l’on termine peut ne pas être compté.
- La vidéo ne montre qu’un animateur seul : ce que voient les autres vient de la documentation publique.

### Vote, fenêtres et corrections du lot 79 (25 décembre)

- **Serveur** : 3 603 essais réussis, 58 ignorés d’origine, 5 échecs qui sont les écarts connus de `tests/postgres/ecarts.mjs`.
- **Chromium** : 221 fichiers de parcours, 1 107 réussis, 2 échecs. Une molette sans fin repoussait l’invitation au vote : la molette ne compte plus comme un geste. Un essai de post-it en série lisait une position pendant le glissement de la vue : il attend maintenant que la note soit posée.
- **Firefox et WebKit** : neuf fichiers voisins, 111 réussis par moteur ; le parcours de vote, 16 sur 16 sur chacun des trois moteurs.
- La suite complète sous Firefox et WebKit reste à la CI.
