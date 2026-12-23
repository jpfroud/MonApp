# Essayer la nouvelle interface de Canevif sur OpenShift

Préversion `recette-canevif-@COURT@`, commit `@COMMIT@`. Elle remplace [f71e6d6](https://github.com/jpfroud/MonApp/commit/f71e6d643a5a6e5b919525c579e570f5a907fbda) et s’installe aussi bien par-dessus [856a63a](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-856a63a).

Cette préversion sert à essayer la nouvelle interface, proche de celle de Mural, et à dire ce qui ne va pas. **Elle n’est pas prête pour la production.** Utiliser un projet OpenShift de recette, avec des données d’essai ou une copie restaurée, et ouvrir Canevif avec Chrome, Edge ou Firefox. Safari n’a été essayé qu’à travers son moteur, sans échec.

- Avant un atelier : [ce qui change pour vos participants](#ce-qui-change-pour-vos-participants).
- Pour l’installer : [mettre à jour](#mettre-à-jour).
- Pour la juger : [quoi essayer, dans l’ordre](#quoi-essayer-dans-lordre), et les [défauts connus](#défauts-connus).
- Pour la quitter : [revenir à la version d’avant](#revenir-à-la-version-davant). **Terminer d’abord les votes et le mode privé.**

## Ce qui change pour vos participants

**Le menu « Animer » est réservé au propriétaire du tableau et aux animateurs qu’il désigne.** Tant qu’il n’est pas désigné, un éditeur ne peut plus :

- lancer le mode privé ;
- rassembler les participants sur sa vue ;
- utiliser le pointeur laser ;
- modifier le plan de présentation.

Il continue d’écrire, de voter, de présenter et de suivre quelqu’un.

**Avant votre premier atelier**, ouvrir le tableau, puis **Personnes**, cliquer sur le nom de la personne et cocher **Peut animer**. On peut aussi choisir le rôle **Animateur** dans **Partager**. Ce choix vaut pour ce tableau seulement.

## Mettre à jour

La base garde son format : aucune migration n’est demandée. Conserver le volume, le nœud, l’adresse, les cookies et les réglages SSO.

Il faut un terminal Bash avec `sha256sum`, `unzip`, `jq`, `skopeo`, `oc` et Node.js 24. Garder le même terminal du début à la fin, et copier les blocs un par un. **Passer au suivant seulement si la dernière ligne affiche `Vérifié`.**

### 1. Avant de commencer

Dans la version en place, **terminer les votes, les questions et les modes privés en cours**, dans chaque tableau. La mise à jour n’a pas été essayée pendant l’un d’eux.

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

Pour une installation déjà en mode roulant, ce qui est le cas de `856a63a` et de `f71e6d6` installées avec leur guide :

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

1. **Accueil.** Créer un tableau en laissant **Emplacement** sur **Tableaux personnels** : il sert à toutes les étapes suivantes. Regarder si les miniatures suffisent pour reconnaître les tableaux. Pour essayer les salons, créer un second tableau et choisir le salon dans **Emplacement** : un tableau personnel ne s’y déplace pas ensuite.
2. **Écrire.** Poser un post-it avec `N`. Le choisir d’un clic et taper : le texte s’ajoute à la suite. Cliquer dans le texte : le curseur se place où l’on a cliqué. Pendant la saisie, `Tab` ajoute le post-it suivant.
3. **Coller.** Copier plusieurs lignes d’un autre logiciel, `Ctrl+V`, puis **Coller en post-it**. Changer d’avis avec **Changer le collage**. Coller aussi une image.
4. **Dessiner et relier.** Glisser une forme depuis la barre de gauche jusqu’au tableau. Connecteurs, dessin à main levée (`P`), gomme, carte mentale. Chercher une icône par son nom français.
5. **Zones.** Créer une zone autour de post-it et la déplacer : ils suivent. La passer en grille, y supprimer un post-it, puis annuler.
6. **Étiquettes, tableaux de cellules, images.** Donner une couleur à une étiquette et la poser sur plusieurs post-it. Écrire dans une cellule, passer à la suivante avec `Tab`. Mettre une légende à une image.
7. **À deux.** Ouvrir le même tableau des deux côtés et modifier en même temps, chacun sur ses objets. Cliquer sur l’avatar de l’autre pour suivre sa vue. Essayer **Présenter**.
8. **Animer.** Désigner l’autre personne avec **Peut animer** : le menu **Animer** apparaît chez elle. Lancer un **Minuteur**, choisir son son de fin. Dans **Outils des participants**, masquer un outil et vérifier avec un éditeur non désigné.
9. **Mode privé.** Attendre que chacun ait fini d’écrire, le lancer, écrire chacun de son côté, vérifier qu’on ne voit que des contours gris, puis révéler.
10. **Vote.** **Animer › Vote › Lancer un vote**, voter en cliquant sur les objets, terminer, lire les résultats. Avec un ou deux votants, le résultat peut révéler le choix de chacun ; un message le dit.
11. **Visiteur.** Ouvrir un lien de contribution dans la fenêtre privée, écrire un post-it et voter. Son écran a encore l’ancienne présentation.
12. **Chercher et exporter.** `Ctrl+F`, puis les filtres. **Options du tableau › Exporter › Exporter en PDF** : une seule page, avec tout le tableau.
13. **Administration.** Pour le propriétaire d’un espace : à l’accueil, **Espace de travail**, puis **Gérer** suivi du nom de l’espace.
14. **Téléphone.** Refaire les étapes 2 et 10 sur un petit écran.

Pour chaque point qui ne va pas, noter l’étape, ce qui était attendu et ce qui s’est passé. Une capture suffit souvent.

## Ce qui change à l’écran

**Nouveau depuis `f71e6d6`**

- **Écrire directement** : taper sur un objet choisi l’écrit, un clic dans le texte place le curseur, et un objet se pose en glissant son outil depuis la barre de gauche.
- **Coller du texte** : une fenêtre propose quatre formes, dont un post-it par ligne, et le choix se change après coup.
- **Étiquettes** : une couleur chacune, commune à tout le tableau, et jusqu’à 20 par post-it.
- **Icônes** : 2 605, avec une recherche en français.
- **Bibliothèque de contenu** : garder un groupe d’objets et le reposer dans un autre tableau.
- **Sélection multiple** : tirer par un espace vide, régler les écarts à la souris, agrandir plusieurs post-it ensemble.
- **Animation** : plusieurs animateurs, onze outils à masquer un par un, un son de minuteur commun à tous.
- **Personnes et recherche** : qui est en ligne ou non, filtres avec le nombre de résultats.
- **Export** : le PDF et le PowerPoint contiennent tout le tableau. L’export d’une page par zone devient une commande à part.
- **Accueil et administration** : vraies miniatures, **Quitter le tableau**, administration en six rubriques avec la liste des membres.
- **Aide** : guide de démarrage au premier tableau, liste des raccourcis avec recherche, vue d’ensemble dessinée.
- **Téléphone** : toucher **Post-it** ouvre tout de suite la saisie ; **Dessiner** et **Photo** sont en bas.

Sur vos tableaux existants, les textes courts des post-it en taille automatique s’affichent plus petits. Rien n’est changé dans le contenu.

**Déjà dans `f71e6d6`, nouveau si vous venez de `856a63a`**

- **Tableau** : outils dans une barre à part, commandes de l’objet au-dessus de lui, menu du tableau sous son titre, zoom et vue d’ensemble en bas.
- **Accueil** : recherche au centre, colonne de gauche, salons.
- **Zones** : elles prennent et emportent les objets qu’elles contiennent.
- **Tableaux de cellules** : saisie directe, lignes et colonnes, fusion, couleurs. **Images** : légende.
- **Animer** réunit minuteur, mode privé, vote sur les objets, verrouillage, outils visibles et pointeur laser.

## Défauts connus

Leur correction est prévue. Il n’est pas utile de les signaler.

**Un contenu se perd ou se montre à tort**

- **Mode privé lancé pendant qu’une personne écrit** : sa note reste commune, et tous peuvent la lire. *En attendant* : que chacun finisse d’écrire avant le lancement.
- **Deux personnes dans le même post-it** : la dernière qui termine efface le texte de l’autre, sans message. *En attendant* : écrire chacun dans le sien.
- **Page rechargée pendant une saisie** : le texte en cours de frappe est perdu. *En attendant* : cliquer à côté de l’objet avant de recharger.

**Une commande est bloquée ou surprend**

- **Tableau de salon dupliqué, archivé puis rétabli, ou rouvert depuis une version** : il devient personnel et ne peut plus être remis dans le salon.
- **Répondre à un commentaire** et **Enregistrer une version** : le clavier n’est pas dans le champ, et ce qu’on tape lance d’autres commandes. *En attendant* : cliquer dans le champ avant de taper.
- **Versions nommées** : après vingt, on ne peut plus en ajouter.
- **Pages d’un PDF posées sur le tableau** : `Ctrl+Z` ne les retire pas. *En attendant* : les sélectionner, puis `Suppr`, et choisir la zone avec son contenu si la question est posée.
- **Mot de passe oublié** : aucun moyen de revenir dans son compte. *En attendant* : le garder en lieu sûr, ou utiliser le SSO.
- **Réseau lent** : une commande faite juste après une autre peut être refusée, par exemple glisser des objets qu’on vient de grouper. Un message demande d’attendre. *En attendant* : patienter une seconde, puis recommencer.
- **Lecture d’un prototype**, avec Chrome ou Edge : chaque changement d’écran attend une seconde, parfois plus. Rien n’est perdu.
- **Étiquettes collées dans un autre tableau** : leurs noms suivent, pas leurs couleurs.

**Corrigé depuis `f71e6d6`** : l’export qui oubliait ce qui est hors des zones, le post-it de grille impossible à supprimer, l’annulation objet par objet après un déplacement aux flèches, le menu qui se refermait après l’enregistrement d’un lien et la vue de chronologie impossible à enregistrer.

## Pendant la mise à jour

Pendant quelques instants, les deux images servent le même tableau. Une personne encore reliée à l’ancienne peut se voir refuser une modification, par exemple sur un post-it de plus de 8 étiquettes ou, avec `856a63a`, sur un objet pivoté rangé dans une zone et sur une zone de plus de 200 objets.

Il n’y a rien à réparer : recharger la page une fois la mise à jour finie. Éviter de lancer un vote ou un mode privé pendant ce temps.

## Revenir à la version d’avant

Le retour n’efface rien : les tableaux et leur contenu restent. Trois précautions évitent une perte.

1. **Terminer le vote en cours et le mode privé**, dans chaque tableau.
2. **Enregistrer une version** des tableaux importants, dans **Options du tableau › Historique**. L’ancienne image sait la rouvrir en entier, comme un nouveau tableau.
3. **Récupérer les zones en grille et leurs post-it supprimés par erreur** dans les 30 dernières minutes, dans **Historique**, liste **Suppressions récupérables** : l’ancienne image les propose encore, mais ne sait pas les rendre.

Ensuite :

1. Faire une sauvegarde, comme à l’étape 4 de la mise à jour.
2. Se placer dans le dossier du paquet de l’ancienne version, `856a63a` ou `f71e6d6`, qui contient son propre modèle, et reprendre l’image relevée à l’étape 1 :

   ```bash
   cd "${PAQUET_ANCIEN:?Dossier du paquet de la version d’avant}"
   DIGEST="${ANCIENNE##*@}"
   [[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] && echo 'Vérifié' || echo 'ARRÊTER : écrire DIGEST=sha256:… avec la valeur notée'
   ```

3. Refaire les étapes 3 et 5 dans ce dossier.

**Sous l’ancienne version, ne pas supprimer un post-it de plus de 8 étiquettes** : ni l’annulation ni **Récupérer** ne le rendent. Il se déplace et se récrit, mais ses étiquettes ne changent pas et il ne se duplique pas. Pour savoir avant le retour quels tableaux en contiennent : [recherche dans la base](runbook.md#retour-avec-des-post-it-de-plus-de-8-étiquettes).

Ce retour a été essayé avec les vraies images, dans les deux sens, vers `856a63a` et vers `f71e6d6` :

| Ce que vous aviez fait | Sous l’ancienne version | Quand la nouvelle revient |
|---|---|---|
| Animateurs désignés | Seul le propriétaire anime | Ils retrouvent leur rôle |
| Outils masqués un par un | Post-it et texte reparaissent ; images, formes et dessin restent masqués s’ils l’étaient | Vos choix reviennent, sauf si l’ancienne les a changés |
| Couleurs d’étiquettes | Noms affichés, sans couleur | Elles reviennent, sauf pour une étiquette renommée entre-temps |
| Icônes | Affichées | Affichées |
| Bibliothèque de contenu | Absente | Elle revient |
| Son de minuteur commun | Chacun entend le sien | Il revient |
| Tableau exporté en JSON avec des étiquettes en couleur | Son import est refusé | Il s’importe |
| Vote terminé | Résultats gardés ; `856a63a` les montre comme une activité | Résultats dans l’historique des votes |

Le titre des zones créées avec la nouvelle version s’affiche au-dessus d’elles sous l’ancienne, puis revient à l’intérieur. Cela se lit dans le code des trois versions ; ce n’a pas été essayé avec les images.

Avec `856a63a` seulement :

| Situation au moment du retour | Dans `856a63a` |
|---|---|
| Vote encore ouvert | Il apparaît comme une question à réponse libre. Le terminer là fait perdre son résultat. À éviter. |
| Mode privé encore ouvert | Chaque auteur voit son texte. Si on termine la manche avec `856a63a`, les post-it paraissent en jaune, sans leur mise en forme. À éviter. |
| Objet pivoté dans une zone | Visible, mais impossible à modifier. Le remettre droit, ou le sortir de la zone, avant de revenir. |
| Zone de plus de 200 objets | Visible, mais impossible à déplacer ou à remplir. |
| Légende d’image | Conservée. Une image qui avait un texte dans `856a63a` le montre comme légende avec la nouvelle. |

## Pas encore comme Mural

Ces points sont prévus. Il n’est pas utile de les signaler. Le [relevé complet](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/project/ecarts-mural.md) comptait 237 écarts le 22 décembre 2026, dont 44 visibles dans les dix premières minutes ; plusieurs sont comblés depuis.

- **Tableaux de cellules et cartes mentales** : pas de bouton « + » au survol, colonnes toujours de même largeur, texte long coupé.
- **Commentaires, plan, présentation, partage, versions** : les fonctions existent, leur présentation est encore l’ancienne.
- **Visiteur sans compte** : il garde l’ancienne présentation, et un objet qu’il crée dans une zone n’y entre pas tout seul.

## Laissé désactivé

Cette préversion n’active rien de nouveau dans la base. Restent désactivés jusqu’à votre décision : les poses de l’historique visiteur V13, le verrou d’animation V3, le nouveau compteur des réactions et le style des liaisons de carte mentale. Conditions et commandes : [mises à jour](rolling.md).

@CONTROLES@
