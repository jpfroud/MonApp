# Essayer la nouvelle interface de Canevif sur OpenShift

Préversion `recette-canevif-@COURT@`, commit `@COMMIT@`. Elle remplace [21e63d8](https://github.com/jpfroud/MonApp/commit/21e63d8ad7b00ed14f2b970b1d739d987cff4315) et s’installe aussi bien par-dessus [856a63a](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-856a63a).

Cette préversion sert à essayer la nouvelle interface, proche de celle de Mural, et à dire ce qui ne va pas. **Elle n’est pas prête pour la production.** Utiliser un projet OpenShift de recette, avec des données d’essai ou une copie restaurée, et ouvrir Canevif avec Chrome, Edge ou Firefox. Safari n’a été essayé qu’à travers son moteur, sans échec.

- Avant un atelier : [ce qui change pour vos participants](#ce-qui-change-pour-vos-participants).
- Pour l’installer : [mettre à jour](#mettre-à-jour).
- Pour la juger : [quoi essayer, dans l’ordre](#quoi-essayer-dans-lordre), et les [défauts connus](#défauts-connus).
- Pour la quitter : [revenir à la version d’avant](#revenir-à-la-version-davant). **Terminer d’abord les votes et le mode privé, et couper les liens visiteurs.**

## Ce qui change pour vos participants

**Un visiteur sans compte dont le lien dit « Peut modifier » a maintenant presque les mêmes outils qu’un membre.** Il déplace, modifie et supprime tout objet qui n’est pas verrouillé, y compris ceux des autres. Avant l’atelier, verrouiller ce qui ne doit pas bouger. Un lien « Peut voir » ne permet toujours que de lire.

**Une étape masquée du plan est un rideau, pas une protection.** Les membres et les visiteurs qui peuvent modifier en reçoivent le contenu. Ne rien y mettre de confidentiel.

**Une aide au placement est allumée pour tous.** Des repères paraissent quand on déplace un objet, et il s’y aligne. Tenir `Ctrl` pendant le geste la suspend. « Aligner sur la grille » marche aussi quand la grille est masquée : pour l’arrêter, clic droit dans le vide.

**Le menu « Animer » reste réservé au propriétaire du tableau et aux animateurs qu’il désigne**, comme dans `21e63d8`. C’est nouveau si vous venez de `856a63a` : un éditeur non désigné ne peut plus lancer le mode privé, rassembler les participants sur sa vue, utiliser le pointeur laser ni modifier le plan. Pour désigner quelqu’un : **Personnes**, son nom, puis **Peut animer**. Ce choix vaut pour ce tableau seulement.

**Si vous venez de `856a63a`, les réactions posées sur les post-it deviennent signées**, y compris celles d’avant : les membres du tableau voient qui a réagi. C’était déjà le cas dans `21e63d8`. Le réglage qui retire ces noms est dans les [consignes d’exploitation](runbook.md).

## Mettre à jour

La base garde son format : aucune migration n’est demandée. Conserver le volume (le disque des données), le nœud (la machine qui le porte), l’adresse, les cookies et les réglages SSO.

Il faut un terminal Bash avec `sha256sum`, `unzip`, `jq`, `skopeo`, `oc` et Node.js 24. Garder le même terminal du début à la fin, et copier les blocs un par un. **Passer au suivant seulement si la dernière ligne affiche `Vérifié`.**

### 1. Avant de commencer

Dans la version en place, **terminer les votes, les questions et les modes privés en cours**, dans chaque tableau. La mise à jour n’a pas été essayée pendant l’un d’eux.

**Retirer aussi les liens visiteurs qui permettent d’écrire**, ouverts avant cette mise à jour, dans **Partager**. Sinon, ceux qui les ont reçus pourront modifier et supprimer les objets des autres. Créer un nouveau lien après la mise à jour si c’est ce que vous voulez.

Chaque propriétaire règle ses propres tableaux : prévenir les autres et fixer une heure.

```bash
verifier() { if [ "$1" = "$2" ]; then echo 'Vérifié'; else echo "ARRÊTER : $3"; fi; }
oc whoami --show-server
verifier "$(oc project -q)" "${PROJET_ESSAI:?Nom du projet OpenShift de recette}" 'un autre projet est ouvert'
```

Relever l’image en place, qui sert au retour, et les adresses de confiance du routeur, si elles sont réglées. Pour une première installation, passer ce bloc.

```bash
EN_PLACE="$(oc -n "$PROJET_ESSAI" get deployment monapp -o json)"
ANCIENNE="$(jq -r '.spec.template.spec.containers[0].image' <<< "$EN_PLACE")"
TRUSTED_PROXY_IPS="$(jq -r '[.spec.template.spec.containers[].env[]? | select(.name == "MONAPP_TRUSTED_PROXY_IPS") | .value // empty] | first // empty' <<< "$EN_PLACE")"
echo "Image du retour, à noter : $ANCIENNE"
echo "Adresses de confiance : ${TRUSTED_PROXY_IPS:-aucune}"
```

L’image du retour doit finir par `@sha256:` et 64 caractères. La garder dans le registre.

### 2. Vérifier et envoyer l’image

Télécharger les quatre fichiers de la préversion dans un même dossier vide, puis s’y placer.

```bash
sha256sum --strict -c SHA256-TELECHARGEMENTS.txt && unzip -q canevif-essai-@COURT@.zip -d canevif-@COURT@ && cd canevif-@COURT@ \
  && sha256sum --strict --quiet -c SHA256SUMS && echo 'Vérifié' || echo 'ARRÊTER : un fichier manque ou a changé'
```

```bash
SOURCE="docker-archive:$PWD/canevif-linux-amd64.tar:canevif:recette-@COURT@"
CONFIG='@CONFIG@'
PLATEFORME=(--override-os linux --override-arch amd64)
verifier "$(skopeo "${PLATEFORME[@]}" inspect --raw "$SOURCE" | jq -er .config.digest)" "$CONFIG" 'l’image du paquet n’est pas celle attendue'
```

```bash
: "${IMAGE_REPOSITORY:?Chemin du dépôt tel que vu par les pods}"
DEST="docker://${REGISTRY_REPOSITORY:-$IMAGE_REPOSITORY}"
skopeo "${PLATEFORME[@]}" copy --digestfile digest-registre.txt "$SOURCE" "$DEST:recette-@COURT@"
DIGEST="$(cat digest-registre.txt)"
verifier "$(skopeo "${PLATEFORME[@]}" inspect --raw "$DEST@$DIGEST" | jq -er .config.digest)" "$CONFIG" 'l’image du registre n’est pas celle du paquet'
```

`REGISTRY_REPOSITORY` sert si votre poste atteint le registre par une autre adresse que les pods.

### 3. Préparer le manifeste

Reprendre les mêmes valeurs que pour la version en place. `NODE`, à l’étape 5, est le nœud qui porte le volume.

```bash
oc process --local -f monapp-template.json \
  -p "IMAGE_REPOSITORY=$IMAGE_REPOSITORY" -p "IMAGE_SHA256=${DIGEST#sha256:}" \
  -p "ROUTE_HOST=${ROUTE_HOST:?}" -p "STORAGE_CLASS=${STORAGE_CLASS:?}" -p "DATA_SIZE=${DATA_SIZE:?}" \
  -p "TRUSTED_PROXY_IPS=${TRUSTED_PROXY_IPS:-}" \
  -p MONAPP_VISITOR_LINKS=1 -p MONAPP_VISITOR_CONTRIBUTION=1 \
  -p MONAPP_MIND_MAP_BRANCH_STYLES=0 -p MONAPP_VISITOR_HISTORY_V13_STYLES=0 -o json > canevif-base.json \
  && BASE=canevif-base.json && echo 'Vérifié' || echo 'ARRÊTER : le manifeste n’est pas complet'
```

Avec le SSO, ajouter le rendu OIDC. Le secret est fourni à part par l’exploitation ([guide SSO](sso-installation.md)).

```bash
node openshift/render-oidc.mjs --issuer "$OIDC_ISSUER" --client-id "$OIDC_CLIENT_ID" \
  --secret-name canevif-oidc --auto-login < "$BASE" > canevif-sso.json \
  && BASE=canevif-sso.json && echo 'Vérifié' || echo 'ARRÊTER : le rendu SSO a échoué'
```

### 4. Sauvegarder

Une copie est créée dans le volume, puis rapatriée et comparée. Elle contient les comptes et les tableaux : la garder dans un endroit protégé, hors du volume.

**Ne pas copier `monapp.sqlite` seul à la main.** Les dernières modifications peuvent se trouver dans le fichier voisin `monapp.sqlite-wal` : sans lui, des tableaux récents manquent. Ne pas supprimer ce fichier non plus. La commande ci-dessous reprend tout.

```bash
NOM="monapp-avant-@COURT@-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
DANS_LE_POD=(oc -n "$PROJET_ESSAI" exec deployment/monapp -- node)
"${DANS_LE_POD[@]}" scripts/backup.mjs --db /var/lib/monapp/monapp.sqlite --out "/var/lib/monapp/$NOM"
EMPREINTE="$("${DANS_LE_POD[@]}" --input-type=module -e '
  import { createReadStream } from "node:fs";
  import { createHash } from "node:crypto";
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(process.argv[1])) hash.update(chunk);
  console.log(hash.digest("hex"));' "/var/lib/monapp/$NOM")"
(umask 077; "${DANS_LE_POD[@]}" --input-type=module -e '
  import { createReadStream } from "node:fs";
  import { pipeline } from "node:stream/promises";
  await pipeline(createReadStream(process.argv[1]), process.stdout);' "/var/lib/monapp/$NOM" > "$NOM")
verifier "$(sha256sum "$NOM" | cut -d' ' -f1)" "${EMPREINTE:-absente}" 'la copie rapatriée est incomplète'
```

### 5. Remplacer l’image

Pour une installation déjà en mode roulant, ce qui est le cas de `856a63a`, de `f71e6d6` et de `21e63d8` installées avec leur guide :

```bash
node openshift/render-rolling.mjs --phase update --node "${NODE:?}" < "$BASE" > canevif-roulant.json
oc -n "$PROJET_ESSAI" apply --dry-run=server -f canevif-roulant.json
oc -n "$PROJET_ESSAI" apply -f canevif-roulant.json
oc -n "$PROJET_ESSAI" rollout status deployment/monapp --timeout=5m
curl --fail --silent --show-error "https://$ROUTE_HOST/api/ready"
```

Pour un volume neuf, appliquer `"$BASE"` à la place de `canevif-roulant.json`. Pour une installation classique, ou plus ancienne que `2c14539`, suivre [les étapes de passage au mode roulant](rolling.md) : elles demandent une courte maintenance.

**Demander ensuite à tout le monde de recharger la page.** Un onglet déjà ouvert garde l’ancienne interface, et peut replacer au mauvais endroit le cadre d’un tableau aux dimensions limitées.

## Quoi essayer, dans l’ordre

Prévoir deux personnes, ou deux navigateurs avec deux comptes, et une fenêtre privée pour le visiteur. Les premières étapes servent aux suivantes.

1. **Accueil et salons.** Créer un tableau sans lui donner de nom, puis le renommer. Créer un salon, y déplacer le tableau, le dupliquer : la copie reste dans le salon. Chercher un tableau par un mot de son nom.
2. **Déplacer.** Sans rien de choisi, poser trois post-it (`N`) et en glisser un près des autres : des repères paraissent. Glisser avec `Alt` pour en faire une copie. Aller jusqu’au bord de l’écran : la vue suit.
3. **Coller et déposer.** Glisser plusieurs images ensemble depuis votre ordinateur. Copier une liste mise en forme depuis Word ou une page web, puis `Ctrl+V`. Copier des objets de Canevif et les coller dans un message : on doit lire leur texte.
4. **Lien en carte.** Coller une adresse web : elle devient une carte, avec un bouton **Ouvrir**.
5. **Tableaux de cellules.** En créer un, tirer une ligne pour changer une largeur, ajouter une colonne avec **+**, mettre une cellule en gras avec un fond, y coller une plage venue d’un tableur.
6. **Zones et grilles.** Choisir des post-it, clic droit, **Ajouter à › Zone**. La passer en grille, y poser un texte, supprimer un post-it, annuler. Supprimer la zone : choisir de garder ou non son contenu.
7. **Visiteur.** Sur un tableau personnel, hors d’un salon, lancer un vote (**Animer › Vote**). Dans **Partager**, choisir **Peut modifier** pour **Toute autre personne avec le lien**. Ouvrir le lien dans la fenêtre privée, choisir un nom et un animal, écrire, voter, réagir avec le bouton du bas. Terminer le vote. Refaire avec **Peut voir**.
8. **Partage.** Inviter un collègue par son nom. Canevif n’envoie pas de courriel : il faut lui transmettre le lien. Sur le tableau du salon, essayer **Accès général** : **Restreint**, puis **Membres de** votre espace de travail. Un lien pour visiteur y demande d’abord un réglage de l’administration de l’espace et la connexion d’entreprise.
9. **À deux.** Écrire en même temps dans le même post-it : les deux textes sont réunis, et un message le dit. Cliquer sur l’avatar de l’autre pour suivre sa vue.
10. **Commenter.** Sans rien de choisi, outil **Commentaire** (`C`) : en poser un sur un objet, un autre dans le vide, puis répondre.
11. **Plan et présentation.** Ajouter des étapes au plan, en masquer une, la révéler, puis **Présenter**.
12. **Mode privé.** Le lancer pendant que l’autre personne écrit : la suite de son texte ne doit pas paraître chez vous. Révéler à la fin. Restent visibles de tous : étiquettes, commentaires, titre du tableau, consignes du plan et jalons.
13. **Vote.** **Animer › Vote › Lancer un vote**, voter, terminer, lire les résultats. Avec un ou deux votants, le résultat peut révéler le choix de chacun ; un message le dit.
14. **Exporter et retrouver.** `Ctrl+E` ouvre toutes les formes d’export. Dans **Options du tableau › Historique des versions**, enregistrer une version, supprimer un objet, puis le récupérer depuis cette version.
15. **Aide et clavier.** Ouvrir l’aide, puis la liste des raccourcis. Parcourir les objets avec `Alt+→`.
16. **Téléphone.** Refaire les étapes 2, 7 et 13 sur un vrai téléphone : aucun n’a servi pendant nos essais. Laisser le doigt appuyé sur un objet, puis choisir **Choisir plusieurs**. Ajouter une photo.

Pour chaque point qui ne va pas, noter l’étape, ce qui était attendu et ce qui s’est passé. Une capture suffit souvent.

## Ce qui change à l’écran

**Nouveau depuis `21e63d8`**

- **Visiteurs** : ils ont le même écran que les membres. Ils choisissent un nom et un animal, voient les autres en direct, écrivent, dessinent, votent, réagissent et suivent le minuteur et la présentation. Un lien « Peut voir » ne montre pas qui est là.
- **Liens en carte** : une adresse collée devient une carte avec son nom et **Ouvrir**. À la première visite d’un site, un message demande confirmation. La carte ne montre pas d’image du site.
- **Accueil et salons** : créer un tableau sans nom, le déplacer d’un salon à l’autre, renommer ou supprimer un salon, quitter un espace, chercher par mots, lire un tableau archivé. Une copie reste dans le salon de l’original.
- **Zones** : une zone neuve est blanche, avec son titre à l’intérieur. **Ajouter à › Zone** entoure la sélection sans ouvrir de fenêtre. Supprimer une zone demande s’il faut garder son contenu.
- **Grilles** : supprimer et dupliquer un post-it y marche ; textes, formes et images peuvent se ranger sous les post-it.
- **Tableaux de cellules** : largeurs et hauteurs à la souris, **+** pour ajouter, mise en forme cellule par cellule, collage d’une plage.
- **Déplacer** : repères d’alignement, copie avec `Alt`, zoom sur la sélection, vue qui suit au bord de l’écran.
- **Coller et déposer** : jusqu’à six images ensemble, SVG et ICO, GIF animés que chacun peut arrêter, recadrage sur l’image même, texte de Word ou d’une page web avec sa mise en forme. Ce qu’on copie se lit aussi dans les autres logiciels.
- **Partage et invitations** : accès général pour les membres de l’espace, invitation par nom ou par adresse, liste des invitations en attente, demandes d’accès dans la cloche. **Mon compte** permet de changer son nom et son mot de passe.
- **Plan, présentation et commentaires** : étapes numérotées, étapes masquées, présentation en plein écran ; commentaires posés sur un objet ou à un endroit du tableau.
- **Exports** : une seule fenêtre (`Ctrl+E`), images jusqu’à 8 192 pixels, une page par zone, annulation possible.
- **Versions et journal** : chronologie des versions, à renommer ou supprimer, récupération d’objets choisis, journal d’activité avec des filtres.
- **Aide et clavier** : une page d’aide avec recherche, les raccourcis dans un volet, une vue d’ensemble qui dessine vraiment le tableau, et un parcours des objets annoncé au lecteur d’écran.
- **Téléphone et tablette** : un appui long ouvre le menu et permet de choisir plusieurs objets, la corbeille reste visible, le stylet dessine. Suivre quelqu’un montre tout ce que cette personne voit.
- **Réseau lent** : une commande donnée trop tôt attend son tour au lieu d’être refusée.
- **Mode privé** : le texte qu’une personne écrit après le lancement reste à elle, même si elle avait déjà commencé.
- **Écrire à deux au même endroit** : les mots de chacun restent. Si les deux ont changé le même mot, le second texte revient à son auteur dans une fenêtre, à copier.

**Déjà dans `21e63d8`, nouveau si vous venez de `856a63a`**

- **Tableau** : outils dans une barre à part, commandes de l’objet au-dessus de lui, menu du tableau sous son titre, zoom et vue d’ensemble en bas.
- **Écrire directement** sur un objet choisi. **Coller du texte** en post-it, en tableau ou en paragraphes.
- **Étiquettes** en couleur, **icônes** avec recherche en français, **bibliothèque** de contenu, **légende** d’image.
- **Animer** réunit minuteur, mode privé, vote sur les objets, verrouillage, outils à masquer et pointeur laser, avec plusieurs animateurs.
- **Administration** en six rubriques, et guide de démarrage au premier tableau.

Sur les tableaux venus de `856a63a`, les textes courts des post-it en taille automatique s’affichent plus petits. Rien n’est changé dans le contenu.

## Défauts connus

Il n’est pas utile de les signaler. Les deux premiers ont été rejoués sur la version de ce paquet.

**Un contenu se perd**

- **Page rechargée pendant une saisie** : le texte en cours de frappe est perdu, comme un commentaire pas encore envoyé. *En attendant* : cliquer à côté de l’objet avant de recharger.

**Une commande surprend**

- **Pages d’un PDF posées sur le tableau** : `Ctrl+Z` ne les retire pas. *En attendant* : les sélectionner, puis `Suppr`, et choisir la zone avec son contenu si la question est posée.
- **Verrouiller plusieurs objets au même instant qu’une autre personne** : si elle les verrouille pendant que vous appuyez sur le bouton, votre clic les déverrouille, sans message. *En attendant* : regarder le cadenas et recommencer.
- **Mode privé lancé pendant qu’une personne écrit dans un objet déjà commun** : la suite de son texte passe dans une note privée, à côté. C’est voulu. Raccourcir un texte commun ou trier un tableau de cellules est refusé jusqu’à la fin de la manche.
- **Tableau créé depuis une version enregistrée** : il naît hors du salon. Le déplacer ensuite.
- **Mot de passe oublié** : aucun moyen de revenir seul dans son compte. *En attendant* : le garder en lieu sûr, ou utiliser le SSO.
- **Beaucoup d’images très lourdes** : une cinquantaine de 300 Ko, déposées d’un coup, peut laisser le tableau « Hors ligne ». *En attendant* : en déposer quelques-unes à la fois.
- **Safari** : déplacer la vue y est peu fluide, d’après les essais avec son moteur.

**Corrigé depuis `21e63d8`** : le mode privé qui laissait lire un texte en cours de frappe, le texte perdu quand deux personnes écrivaient dans le même post-it, le clavier absent du champ de réponse à un commentaire et du nom d’une version, le tableau de salon dupliqué ou rétabli qui devenait personnel, les vingt versions qu’on ne pouvait plus supprimer, la commande refusée quand le réseau est lent, l’attente à chaque écran d’un prototype et les couleurs d’étiquettes perdues en changeant de tableau.

## Pendant la mise à jour

Pendant quelques instants, les deux images servent le même tableau. Une personne encore reliée à l’ancienne peut se voir refuser une modification, par exemple sur une grille qui contient autre chose que des post-it. Elle peut aussi voir une étape masquée du plan.

Il n’y a rien à réparer : recharger la page une fois la mise à jour finie. Pendant ce temps, éviter de lancer un vote ou un mode privé, et de changer les fonds d’un tableau de cellules ou le plan de présentation.

## Revenir à la version d’avant

Revenir n’efface rien par soi-même. Certains gestes faits ensuite sous l’ancienne version perdent un réglage, et un contenu masqué redevient visible. À faire avant, dans chaque tableau concerné :

1. **Terminer le vote en cours et le mode privé.**
2. **Étapes masquées du plan : l’ancienne version en montre le contenu à tout le monde**, même à un visiteur en lecture seule. Le plus simple est de couper tous les liens visiteurs pendant le retour, comme indiqué plus bas. Les membres du tableau, eux, verront ce contenu.
3. **Accès général « Membres de » : le remettre sur « Restreint »** s’il doit rester fermé. L’ancienne version n’ouvre plus par ce lien, mais il se rouvre tout seul quand la nouvelle revient.
4. **Grilles qui contiennent autre chose que des post-it : sortir ces objets de la grille**, surtout pour revenir à `856a63a`.
5. **Enregistrer une version** des tableaux importants, dans **Options du tableau › Historique des versions**.
6. **Récupérer les zones en grille et leurs post-it supprimés par erreur** dans les 30 dernières minutes, dans **Options du tableau › Journal d’activité**, liste **Suppressions récupérables** : l’ancienne image ne sait pas toujours les rendre.
7. **Annuler les invitations en attente** dont vous ne voulez plus, dans **Partager** : `856a63a` ne sait pas le faire.

Ensuite :

1. Faire une sauvegarde, comme à l’étape 4 de la mise à jour.
2. Se placer dans le dossier du paquet de l’ancienne version, `21e63d8` ou `856a63a`, qui contient son propre modèle, et reprendre l’image relevée à l’étape 1 :

   ```bash
   cd "${PAQUET_ANCIEN:?Dossier du paquet de la version d’avant}"
   DIGEST="${ANCIENNE##*@}"
   [[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] && echo 'Vérifié' || echo 'ARRÊTER : écrire DIGEST=sha256:… avec la valeur notée'
   ```

3. Refaire les étapes 3 et 5 dans ce dossier. **À l’étape 3, écrire `MONAPP_VISITOR_LINKS=0` et `MONAPP_VISITOR_CONTRIBUTION=0`** pour couper tous les liens visiteurs : essayé, un visiteur ne reçoit alors plus rien. Les liens encore valables remarchent quand ces réglages repassent à 1.

**Sous l’ancienne version, ne pas faire ces trois gestes** :

- **changer le fond d’une cellule** : cela efface les largeurs, les hauteurs et la mise en forme de tout le tableau de cellules ;
- **modifier le plan de présentation** : ses étapes masquées cessent de l’être, même quand la nouvelle version revient ;
- **supprimer un post-it d’une grille qui contient autre chose** : la grille peut rester bloquée au retour de la nouvelle version. Y supprimer un autre post-it la débloque.

Le retour a été essayé avec les vraies images, dans les deux sens, vers `21e63d8` et vers `856a63a`. L’effet du changement de fond a été vérifié avec le code de `21e63d8`, pas à l’écran.

| Ce que vous aviez fait | Sous l’ancienne version | Quand la nouvelle revient |
|---|---|---|
| Tableau de cellules mis en forme | Lignes de même hauteur, texte ordinaire | Tout revient, sauf si un fond a été changé |
| Grille avec autre chose que des post-it | Impossible à déplacer. Avec `856a63a`, le tableau entier ne se duplique pas et ses versions ne se rouvrent pas | Elle se déplace de nouveau |
| Zone neuve | Titre au-dessus | Titre à l’intérieur |
| Lien en carte | Affiché, sans bouton **Ouvrir** | Le bouton revient |
| Étape masquée | **Visible de tous** | Masquée, si le plan n’a pas changé |
| Commentaire posé dans le vide | Gardé | Gardé, à sa place |
| Accès général « Membres de » | Le lien ne fait plus entrer personne ; ceux qui sont déjà entrés restent | Le lien refait entrer |
| Visiteur en lecture seule | Il lit toujours, étapes masquées comprises, sauf si les liens sont coupés | Il lit, sans les étapes masquées |
| Canevas borné | Le cadre peut paraître à un autre endroit (lu dans le code, non essayé) | Il reprend sa place, si ses dimensions n’ont pas changé |

Avec `856a63a` seulement :

| Situation au moment du retour | Dans `856a63a` |
|---|---|
| Vote encore ouvert | Il apparaît comme une question à réponse libre. Le terminer là fait perdre son résultat. À éviter. |
| Vote terminé | Résultats gardés, montrés comme une activité. |
| Mode privé encore ouvert | Si on termine la manche là, les post-it paraissent en jaune, sans leur mise en forme. À éviter. |
| Animateurs désignés | Seul le propriétaire anime. Ils retrouvent leur rôle ensuite. |
| Couleurs d’étiquettes, bibliothèque de contenu | Absentes. Elles reviennent ensuite, sauf la couleur d’une étiquette renommée entre-temps. |
| Post-it de plus de 8 étiquettes | Ses étiquettes ne changent pas et il ne se duplique pas. **Ne pas le supprimer** : rien ne le rendrait. [Les trouver dans la base](runbook.md#retour-avec-des-post-it-de-plus-de-8-étiquettes). |
| Tableau exporté en JSON avec des étiquettes en couleur | Son import est refusé. |
| Objet pivoté dans une zone | Visible, mais impossible à modifier. Le sortir de la zone avant de revenir. |
| Zone de plus de 200 objets | Visible, mais impossible à déplacer ou à remplir. |
| Invitation non utilisée | Impossible à annuler. Elle reste valable jusqu’à son échéance, 7 jours au plus. Lu dans le code, non essayé. |

## Pas encore comme Mural

Ces points sont prévus ou attendent une décision. Il n’est pas utile de les signaler. [Relevé complet](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/project/ecarts-mural.md).

- **Visiteur** : pas de recherche, pas d’import de fichier autre qu’une image, pas de réaction sur un post-it, pas de **Plus d’outils**.
- **Liens en carte** : ni image ni titre lus sur le site, pas de vidéo jouée sur place.
- **Frappe** : on ne voit pas les lettres d’un collègue pendant qu’il écrit, seulement son texte une fois terminé.
- **Invitations** : aucun courriel n’est envoyé.
- **Versions** : vingt au plus sous un nom. Canevif en garde aussi tout seul, 90 par tableau et 90 jours au plus : un contenu supprimé peut donc y rester.
- **PDF** : le texte y est une image ; il ne se cherche pas et ne se copie pas.

## Taille d’une installation

Un espace de travail accepte 200 membres, 200 tableaux actifs et 20 salons ; l’annuaire, 200 groupes de 200 membres. La tenue avec des milliers de comptes au total n’est pas encore mesurée : commencer par un groupe pilote.

## Laissé désactivé

Cette préversion n’active rien de nouveau dans la base. Restent désactivés jusqu’à votre décision : l’entrée d’une personne extérieure à l’espace par l’accès général (« Toute personne ayant un compte »), et quatre réglages techniques, à laisser tels quels : l’historique visiteur V13, le verrou d’animation V3, le nouveau compteur des réactions et le style des liaisons de carte mentale. Conditions et commandes : [mises à jour](rolling.md).

@CONTROLES@
