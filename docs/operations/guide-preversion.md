# Essayer la nouvelle interface de Canevif sur OpenShift

Préversion `recette-canevif-@COURT@`, commit `@COMMIT@`. Elle fait suite à [856a63a](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-856a63a).

Cette préversion sert à essayer la nouvelle interface, proche de celle de Mural, et à dire ce qui ne va pas. **Elle n’est pas prête pour la production.** Utiliser un projet OpenShift de recette, avec des données d’essai ou une copie restaurée.

**Utiliser Chrome ou Edge.** Sous Firefox et Safari, quelques essais automatiques échouent encore ([détail](#contrôles-de-ce-paquet)).

- Pour l’installer : [mettre à jour](#mettre-à-jour).
- Pour la juger : [quoi essayer, dans l’ordre](#quoi-essayer-dans-lordre), et les [défauts connus](#défauts-connus).
- Pour la quitter : [revenir à 856a63a](#revenir-à-856a63a). **Terminer d’abord les votes et le mode privé.**

## Mettre à jour

La base garde son format : aucune migration n’est demandée. Conserver le volume, le nœud, l’adresse, les cookies et les réglages SSO.

Il faut un terminal Bash avec `sha256sum`, `unzip`, `jq`, `skopeo`, `oc` et Node.js 24. Garder le même terminal du début à la fin, et copier les blocs un par un. **Passer au suivant seulement si la dernière ligne affiche `Vérifié`.**

### 1. Avant de commencer

Dans `856a63a`, **terminer les votes, les questions et les modes privés en cours**, dans chaque tableau. La mise à jour n’a pas été essayée pendant l’un d’eux.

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

Reprendre les mêmes valeurs que pour `856a63a`. `NODE`, à l’étape 5, est le nœud qui porte le volume.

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

1. **Accueil.** Créer un tableau en laissant **Emplacement** sur **Tableaux personnels** : il sert à toutes les étapes suivantes. Le retrouver dans les récents, l’ajouter aux favoris. Regarder si les miniatures suffisent pour le reconnaître. Pour essayer les salons, créer un second tableau et choisir le salon dans **Emplacement** : un tableau personnel ne s’y déplace pas ensuite.
2. **Écrire.** Poser des post-it avec `N`, puis avec **Post-it en série**. Écrire, déplacer, changer la couleur et la taille depuis la barre au-dessus de l’objet. Elle doit rester en place pendant la saisie.
3. **Coller.** Coller plusieurs lignes d’un autre logiciel, puis une image.
4. **Dessiner et relier.** Formes, connecteurs, dessin à main levée (`P`), gomme, carte mentale.
5. **Zones.** Créer une zone autour de post-it et la déplacer : ils suivent. En ajouter un dedans, en sortir un. Supprimer la zone en gardant son contenu, puis annuler.
6. **Tableaux de cellules, images, étiquettes.** Écrire dans une cellule, passer à la suivante avec `Tab`, ajouter une ligne, colorer une colonne. Mettre une légende à une image. Poser une étiquette.
7. **À deux.** Ouvrir le même tableau des deux côtés et modifier en même temps, chacun sur ses objets. Essayer **Partager**, puis **Présenter**.
8. **Animer.** Lancer un **Minuteur** et vérifier que l’autre personne le voit. Essayer **Verrouillage** et **Outils des participants**.
9. **Mode privé.** Attendre que chacun ait fini d’écrire, le lancer, écrire chacun de son côté, vérifier qu’on ne voit que des contours gris, puis révéler.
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

## Défauts connus

Ils sont dans cette préversion ; leur correction est prévue. Il n’est pas utile de les signaler.

**Un contenu se perd ou se montre à tort**

- **Mode privé lancé pendant qu’une personne écrit** : sa note reste commune, et tous peuvent la lire. *En attendant* : que chacun finisse d’écrire avant le lancement.
- **Deux personnes dans le même post-it** : la dernière qui termine efface le texte de l’autre, sans message. *En attendant* : écrire chacun dans le sien.
- **Page rechargée pendant une saisie** : le texte en cours de frappe est perdu. *En attendant* : cliquer à côté de l’objet avant de recharger.
- **Export PDF ou PowerPoint d’un tableau qui a des zones** : ce qui est hors des zones manque, sans message. *En attendant* : exporter en PNG, qui contient tout.

**Une commande est bloquée ou surprend**

- **Post-it rangé dans une zone en grille** : il ne se supprime pas. *En attendant* : dans la barre de la zone, passer en **Disposition libre**, supprimer le post-it, puis revenir en grille.
- **Tableau de salon dupliqué ou restauré** : il quitte son salon, et ne peut plus y être remis.
- **Répondre à un commentaire** et **Enregistrer une version** : le clavier n’est pas dans le champ, et ce qu’on tape lance d’autres commandes. *En attendant* : cliquer dans le champ avant de taper.
- **Versions nommées** : après vingt, on ne peut plus en ajouter.
- **Pages d’un PDF posées sur le tableau** : `Ctrl+Z` ne les retire pas. *En attendant* : les sélectionner, puis `Suppr`.
- **Mot de passe oublié** : aucun moyen de revenir dans son compte. *En attendant* : le garder en lieu sûr, ou utiliser le SSO.
- **Annuler juste après une action** : `Ctrl+Z` peut être ignoré si le réseau est lent. *En attendant* : patienter une seconde, puis recommencer.
- **Plusieurs objets déplacés avec les flèches** : il faut une annulation par objet.
- Rare : un menu ouvert juste après l’enregistrement d’un lien se referme tout seul. Le rouvrir.
- Rare : dans la chronologie d’un tableau de cellules, deux réglages changés coup sur coup empêchent d’enregistrer la vue. Cliquer sur **Suivante** la débloque.

## Pendant la mise à jour

Pendant quelques instants, les deux images servent le même tableau. Une personne encore reliée à `856a63a` peut se voir refuser :

- toute modification d’un objet pivoté rangé dans une zone, avec le message « Remettez l’objet à zéro degré… » ;
- le déplacement ou le remplissage d’une zone de plus de 200 objets ;
- pour un visiteur, un post-it rectangulaire au nouveau format.

Il n’y a rien à réparer : recharger la page une fois la mise à jour finie. Éviter de lancer un vote ou un mode privé pendant ce temps.

## Revenir à 856a63a

1. **Terminer le vote en cours et le mode privé**, dans chaque tableau. Remettre droits les objets pivotés rangés dans une zone.
2. Faire une sauvegarde, comme à l’étape 4 de la mise à jour.
3. Se placer dans le dossier du paquet de `856a63a`, qui contient son propre modèle, et reprendre l’image relevée à l’étape 1 :

   ```bash
   cd "${PAQUET_856A63A:?Dossier du paquet canevif-856a63a}"
   DIGEST="${ANCIENNE##*@}"
   [[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] && echo 'Vérifié' || echo 'ARRÊTER : écrire DIGEST=sha256:… avec la valeur notée'
   ```

4. Refaire les étapes 3 et 5 dans ce dossier.

Les tableaux et leur contenu restent. Ce retour a été essayé avec les deux vraies images, dans les deux sens :

| Situation au moment du retour | Dans `856a63a` |
|---|---|
| Vote terminé | Ses résultats se lisent comme une activité. Ils reviennent dans l’historique des votes avec la nouvelle image. |
| Vote encore ouvert | Il apparaît comme une question à réponse libre. À éviter. |
| Mode privé encore ouvert | Chaque auteur voit son texte. Si on termine la manche avec `856a63a`, les post-it paraissent en jaune, sans leur mise en forme. À éviter. |
| Objet pivoté dans une zone | Visible, mais impossible à modifier. Le remettre droit, ou le sortir de la zone, avant de revenir. |
| Légende d’image | Conservée. Une image qui avait un texte dans `856a63a` le montre comme légende avec la nouvelle. |

## Pas encore comme Mural

Ces points sont prévus. Il n’est pas utile de les signaler. Le [relevé complet](https://github.com/jpfroud/MonApp/blob/fdab2022319bb394801d0203fa1e7f2e9c09c354/docs/project/ecarts-mural.md) compte 237 écarts, dont 44 visibles dans les dix premières minutes.

- **Premiers gestes** : taper sur un objet sélectionné ne l’écrit pas, cliquer dans un texte ne place pas le curseur, et rien ne se pose en glissant depuis la barre de gauche.
- **Tableaux de cellules et cartes mentales** : pas de bouton « + » au survol, colonnes toujours de même largeur, texte long coupé.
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
