# Essayer la nouvelle interface de Canevif sur OpenShift

Préversion `recette-canevif-@COURT@`, commit `@COMMIT@`. Elle fait suite à [856a63a](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-856a63a).

Cette préversion sert à essayer la nouvelle interface, proche de celle de Mural, et à dire ce qui ne va pas. **Elle n’est pas prête pour la production.** Utiliser un projet OpenShift de recette, avec des données d’essai ou une copie restaurée.

- Pour l’installer : [mettre à jour](#mettre-à-jour).
- Pour la juger : [quoi essayer, dans l’ordre](#quoi-essayer-dans-lordre).
- Pour la quitter : [revenir à 856a63a](#revenir-à-856a63a). **Terminer d’abord les votes et le mode privé.**

## Mettre à jour

La base garde son format : aucune migration n’est demandée. Conserver le volume, le nœud, l’adresse, les cookies et les réglages SSO.

### 1. Vérifier et envoyer l’image

Il faut un terminal Bash avec `sha256sum`, `unzip`, `jq`, `skopeo`, `oc` et Node.js 24.

```bash
sha256sum --strict -c SHA256-TELECHARGEMENTS.txt
mkdir canevif-@COURT@
unzip -q canevif-essai-@COURT@.zip -d canevif-@COURT@
cd canevif-@COURT@
sha256sum --strict -c SHA256SUMS
SOURCE="docker-archive:$PWD/canevif-linux-amd64.tar:canevif:recette-@COURT@"
CONFIG='@CONFIG@'
PLATEFORME=(--override-os linux --override-arch amd64)
test "$(skopeo "${PLATEFORME[@]}" inspect --raw "$SOURCE" | jq -er .config.digest)" = "$CONFIG"
: "${IMAGE_REPOSITORY:?Chemin du dépôt tel que vu par les pods}"
: "${REGISTRY_REPOSITORY:=$IMAGE_REPOSITORY}"
DEST="docker://$REGISTRY_REPOSITORY"
skopeo "${PLATEFORME[@]}" copy --digestfile digest-registre.txt "$SOURCE" "$DEST:recette-@COURT@"
DIGEST="$(cat digest-registre.txt)"
test "$(skopeo "${PLATEFORME[@]}" inspect --raw "$DEST@$DIGEST" | jq -er .config.digest)" = "$CONFIG"
```

Garder dans le registre l’image `856a63a` et noter son digest : c’est elle qui sert au retour.

### 2. Préparer le manifeste

Reprendre les mêmes valeurs que pour `856a63a`. `NODE` est le nœud qui porte le volume.

```bash
oc whoami --show-server
test "$(oc project -q)" = "${PROJET_ESSAI:?}"
oc process --local -f monapp-template.json \
  -p "IMAGE_REPOSITORY=$IMAGE_REPOSITORY" -p "IMAGE_SHA256=${DIGEST#sha256:}" \
  -p "ROUTE_HOST=${ROUTE_HOST:?}" -p "STORAGE_CLASS=${STORAGE_CLASS:?}" -p "DATA_SIZE=${DATA_SIZE:?}" \
  -p MONAPP_VISITOR_LINKS=1 -p MONAPP_VISITOR_CONTRIBUTION=1 \
  -p MONAPP_MIND_MAP_BRANCH_STYLES=0 -p MONAPP_VISITOR_HISTORY_V13_STYLES=0 -o json > canevif-base.json
BASE=canevif-base.json
```

Avec le SSO, ajouter le rendu OIDC. Le secret est fourni à part par l’exploitation ([guide SSO](sso-installation.md)).

```bash
node openshift/render-oidc.mjs --issuer "$OIDC_ISSUER" --client-id "$OIDC_CLIENT_ID" \
  --secret-name canevif-oidc --auto-login < "$BASE" > canevif-sso.json
BASE=canevif-sso.json
```

### 3. Sauvegarder

La commande écrit un nouveau fichier dans le volume. Le copier ensuite dans un endroit protégé.

```bash
SAUVEGARDE="/var/lib/monapp/monapp-avant-@COURT@-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
oc -n "$PROJET_ESSAI" exec deployment/monapp -- node scripts/backup.mjs --db /var/lib/monapp/monapp.sqlite --out "$SAUVEGARDE"
```

### 4. Remplacer l’image

Pour une installation déjà en mode roulant, ce qui est le cas de `856a63a` installée avec son guide :

```bash
node openshift/render-rolling.mjs --phase update --node "${NODE:?}" < "$BASE" > canevif-roulant.json
oc -n "$PROJET_ESSAI" apply --dry-run=server -f canevif-roulant.json
oc -n "$PROJET_ESSAI" apply -f canevif-roulant.json
oc -n "$PROJET_ESSAI" rollout status deployment/monapp --timeout=5m
curl --fail --silent --show-error "https://$ROUTE_HOST/api/ready"
```

Pour un volume neuf, appliquer `"$BASE"` à la place de `canevif-roulant.json`. Pour une installation classique, ou plus ancienne que `2c14539`, suivre [les étapes de passage au mode roulant](rolling.md) : elles demandent une courte maintenance.

Recharger ensuite les onglets déjà ouverts : ils gardent l’ancienne interface jusque-là.

## Quoi essayer, dans l’ordre

Prévoir deux personnes, ou deux navigateurs avec deux comptes, et une fenêtre privée pour le visiteur. Les premières étapes servent aux suivantes.

1. **Accueil.** Créer un tableau, le retrouver dans les récents, l’ajouter aux favoris, le ranger dans un salon. Regarder si les miniatures suffisent pour le reconnaître.
2. **Écrire.** Poser des post-it avec `N`, puis avec **Post-it en série**. Écrire, déplacer, changer la couleur et la taille depuis la barre au-dessus de l’objet. Elle doit rester en place pendant la saisie.
3. **Coller.** Coller plusieurs lignes d’un autre logiciel, puis une image.
4. **Dessiner et relier.** Formes, connecteurs, dessin à main levée (`P`), gomme, carte mentale.
5. **Zones.** Créer une zone autour de post-it et la déplacer : ils suivent. En ajouter un dedans, en sortir un. Supprimer la zone en gardant son contenu, puis annuler.
6. **Tableaux de cellules, images, étiquettes.** Écrire dans une cellule, passer à la suivante avec `Tab`, ajouter une ligne, colorer une colonne. Mettre une légende à une image. Poser une étiquette.
7. **À deux.** Ouvrir le même tableau des deux côtés et modifier en même temps. Essayer **Partager**, puis **Présenter**.
8. **Animer.** Lancer un **Minuteur** et vérifier que l’autre personne le voit. Essayer **Verrouillage** et **Outils des participants**.
9. **Mode privé.** Le lancer, écrire chacun de son côté, vérifier qu’on ne voit que des contours gris, puis révéler.
10. **Vote.** **Animer › Vote › Lancer un vote**, voter en cliquant sur les objets, terminer, lire les résultats. Avec un ou deux votants, le résultat peut révéler le choix de chacun ; un message le dit.
11. **Visiteur.** Ouvrir un lien de contribution dans la fenêtre privée, écrire un post-it et voter. Son écran a encore l’ancienne présentation.
12. **Téléphone.** Refaire les étapes 2 et 10 sur un petit écran.

Pour chaque point qui ne va pas, noter l’étape, ce qui était attendu et ce qui s’est passé. Une capture suffit souvent.

## Ce qui change à l’écran

- **Accueil** refait : recherche au centre, colonne de gauche, salons, miniatures du vrai contenu.
- **Tableau** : outils dans une barre à part, commandes de l’objet au-dessus de lui, menu du tableau sous son titre, zoom et vue d’ensemble en bas.
- **Zones** : elles prennent et emportent les objets qu’elles contiennent.
- **Tableaux de cellules** : saisie directe, lignes et colonnes, fusion, couleurs. **Images** : légende. **Étiquettes** : choix, création et icône dans la même liste.
- **Animer** réunit minuteur, mode privé, vote sur les objets, verrouillage, outils visibles et pointeur laser.

## Pendant la mise à jour

Pendant quelques instants, les deux images servent le même tableau. Une personne encore reliée à `856a63a` peut se voir refuser :

- toute modification d’un objet pivoté rangé dans une zone, avec le message « Remettez l’objet à zéro degré… » ;
- le déplacement ou le remplissage d’une zone de plus de 200 objets ;
- pour un visiteur, un post-it rectangulaire au nouveau format.

Il n’y a rien à réparer : recharger la page une fois la mise à jour finie. Éviter de lancer un vote ou un mode privé pendant ce temps.

## Revenir à 856a63a

1. **Terminer le vote en cours et le mode privé**, dans chaque tableau. Remettre droits les objets pivotés rangés dans une zone.
2. Faire une sauvegarde, comme à l’étape 3 ci-dessus.
3. Refaire les étapes 2 et 4 avec le digest de `856a63a` gardé dans le registre, et le modèle livré avec elle.

Les tableaux et leur contenu restent. Ce retour a été essayé avec les deux vraies images, dans les deux sens :

| Situation au moment du retour | Dans `856a63a` |
|---|---|
| Vote terminé | Ses résultats se lisent comme une activité. Ils reviennent dans l’historique des votes avec la nouvelle image. |
| Vote encore ouvert | Il apparaît comme une question à réponse libre. À éviter. |
| Mode privé encore ouvert | Chaque auteur voit son texte. Si on termine la manche avec `856a63a`, les post-it paraissent en jaune, sans leur mise en forme. À éviter. |
| Objet pivoté dans une zone | Visible, mais impossible à modifier. Le remettre droit, ou le sortir de la zone, avant de revenir. |
| Légende d’image | Conservée. Une image qui avait un texte dans `856a63a` le montre comme légende avec la nouvelle. |

L’inverse n’a pas été essayé : un vote ou une manche privée **lancés dans `856a63a`** avant la mise à jour. Les terminer avant.

## Pas encore comme Mural

Ces points sont prévus. Il n’est pas utile de les signaler.

- **Coller du texte** (lot 16) : la fenêtre de choix illustrée, le bouton pour changer d’avis après le collage, l’espacement réglable à la souris et la même taille de texte pour toutes les notes collées.
- **Personnes, commentaires, recherche** (lot 08) : les fonctions existent, leur présentation est encore l’ancienne.
- **Plan, présentation, partage, versions** (lot 09) : même chose.
- **Visiteur sans compte** (lot 11) : il garde l’ancienne présentation, et un objet qu’il crée dans une zone n’y entre pas tout seul.
- **Étiquettes** (lot 13) : elles n’ont pas encore chacune leur couleur.
- **Droits et animation** (lot 14) : quitter un tableau, avoir plusieurs animateurs, masquer chaque outil séparément, choisir un son de minuteur commun. Aujourd’hui, seul le propriétaire anime.
- **Administration** (lot 15) : une seule longue page. Les très grands tableaux n’ont pas de vraie miniature.

## Laissé désactivé

Cette préversion n’active rien de nouveau dans la base. Restent désactivés jusqu’à votre décision : les poses de l’historique visiteur V13, le verrou d’animation V3, le nouveau compteur des réactions et le style des liaisons de carte mentale. Conditions et commandes : [mises à jour](rolling.md).

@CONTROLES@
