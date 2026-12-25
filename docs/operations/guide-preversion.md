# Essayer la nouvelle interface de Canevif

Préversion `recette-canevif-@COURT@`, commit `@COMMIT@`. Elle remplace [c2e490e](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-c2e490e), la dernière mise en ligne. Elle s’installe aussi bien par-dessus [7d206f3](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-7d206f3), [7fd81ed](https://github.com/jpfroud/MonApp/commit/7fd81edab864a8f4429dacb93a30301cb92013e5), [63cd282](https://github.com/jpfroud/MonApp/commit/63cd2828e66f19837ff7677bcd6917651cb704ad), [e45dd7c](https://github.com/jpfroud/MonApp/commit/e45dd7c3e8224572fea8ce839939f68b66d2d37d), [21e63d8](https://github.com/jpfroud/MonApp/commit/21e63d8ad7b00ed14f2b970b1d739d987cff4315) ou [856a63a](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-856a63a).

Cette préversion sert à essayer la nouvelle interface, proche de celle de Mural, et à dire ce qui ne va pas. **Elle n’est pas prête pour la production.** Utiliser un projet OpenShift de recette, avec des données d’essai ou une copie restaurée, et ouvrir Canevif avec Chrome, Edge ou Firefox. Safari n’a été essayé qu’à travers son moteur, WebKit.

- Avant un atelier : [ce qui change pour les participants](#ce-qui-change-pour-les-participants).
- Pour l’installer sur OpenShift : [mettre à jour](#mettre-à-jour).
- Pour l’essayer sur votre PC : [Windows et Docker](#essayer-sur-un-pc-windows-avec-docker).
- Pour la juger : [quoi essayer, dans l’ordre](#quoi-essayer-dans-lordre), et les [défauts connus](#défauts-connus).
- Pour la quitter : [revenir à la version d’avant](#revenir-à-la-version-davant). **Terminer d’abord les votes et le mode privé.**

## Ce qui change pour les participants

**Nouveau depuis `c2e490e`** :

- **Un tableau se rouvre là où on l’a quitté**, au même endroit et au même zoom. Chacun a sa propre vue, gardée dans son navigateur et effacée quand il se déconnecte. La vue de départ choisie par le propriétaire ne sert plus qu’à la première visite. *À dire en début d’atelier* : pour amener tout le monde au même endroit, utiliser **Faire suivre** ou les commandes d’animation.
- **`Ctrl+D` pose la copie à côté**, à droite et à la même hauteur, plus par-dessus l’original. Le `Ctrl+D` suivant continue la rangée.
- **Un clic sur un point de liaison crée la suite** : le même objet, vide, posé à côté et relié. Tirer le point dans le vide donne le choix de l’objet.
- **Tout le monde peut revoir les votes terminés**, sans animer : bouton **Vote**, en haut à droite. Un visiteur aussi, même en lecture seule. Ce sont des totaux, jamais des noms.
- **Les réactions restent visibles de loin**, jusqu’à 30 % d’échelle. Elles sont dans une pastille blanche, à cheval sur le bas du post-it, bordée de bleu quand on a réagi.
- **Le cadenas ne se voit plus au repos.** Il paraît quand on choisit l’objet verrouillé. Tirer cet objet dit toujours qu’il est verrouillé.
- **Un visiteur qui peut modifier peut présenter**, sur son seul écran, et poser un commentaire avec la touche `C`.
- **Les gestes des autres sont fluides** : curseurs, objets déplacés, pointeur laser et vue suivie.

### Changer de langue

Français et anglais. Le choix vaut pour le navigateur utilisé et passe avant le réglage du navigateur.

| Qui | Où |
|---|---|
| Avant de se connecter | La liste sous le formulaire de connexion |
| Une personne connectée | **Mon compte › Profil › Langue**. En anglais : **My account › Profile › Language** |
| Un visiteur, un participant | La liste de sa page d’entrée, avant de choisir son nom |

La page se recharge alors dans la nouvelle langue. Si le navigateur ne demande ni français ni anglais, Canevif reste en français ; l’exploitation peut choisir l’anglais avec `MONAPP_DEFAULT_LANGUAGE=en`.

**L’anglais n’a pas été relu par une personne anglophone.** Un mot maladroit nous intéresse.

## Si vos participants viennent d’une version plus ancienne

**Si vous venez de `7d206f3` ou d’avant**, ceci était déjà dans `c2e490e` :

- **Canevif s’ouvre en anglais si le navigateur est en anglais**, pour un membre comme pour un visiteur. Dans une même salle, chacun garde sa langue. Le contenu des tableaux n’est jamais traduit. [Changer de langue](#changer-de-langue).
- **Une zone emporte tout ce qu’elle entoure en entier, cartes mentales comprises**, même rangée en grille. Supprimer la zone et son contenu supprime la carte ; `Ctrl+Z` la rend. Une carte qui dépasse reste dehors, tout entière. Un objet verrouillé posé sur le tableau ne suit pas une zone neuve. Une grille ne prend ni une autre grille, ni un planificateur.
- **« Afficher le dernier éditeur » marche sur tous les types d’objets.** Le nom paraît sous l’objet, pour tout le monde. L’auteur d’un objet créé dans un mode privé sans auteurs reste anonyme.
- **Le clic droit ouvre le menu de Canevif partout sur un tableau de cellules**, y compris sur ses traits, ses bords et ses boutons **+**.
- **Une IA peut aider, si l’exploitation en a branché une.** Sinon, rien ne change à l’écran. Avant le premier envoi, une fenêtre dit ce qui part. Rien ne se pose sur le tableau sans votre accord. Les visiteurs, les invités d’un espace et les lecteurs ne peuvent pas s’en servir, mais un membre peut lui envoyer un texte qu’ils ont écrit. **À dire à tous les participants.** [Détail](#lia-si-elle-est-branchée).

**Si vous venez de `7fd81ed` ou d’avant**, ceci était déjà dans `7d206f3` :

- **En mode privé, on peut aussi poser des images et des tableaux.** Ils sont enregistrés tout de suite : recharger la page ne les perd pas. Les autres membres voient un contour gris, sans contenu ni nom. Cartes, zones et fichiers attendent toujours la fin.
- **L’animateur peut réserver le déverrouillage de presque tout objet**, plus seulement des post-it, textes et ellipses. Au clic droit, il peut le déplacer ou le supprimer sans lever le verrou. Un objet déjà rangé dans une zone ou un groupe garde le verrou ordinaire.
- **Un vote s’ouvre et se ferme chez tout le monde presque aussitôt.** S’il est effacé, les totaux affichés disparaissent aussi.
- **Un trait coudé se façonne** : le choisir, puis tirer l’un de ses segments. Tant que personne ne l’a façonné, il contourne seul une forme placée sur son chemin.
- **Le texte d’une forme rétrécit pour tenir en entier**, si personne n’a choisi sa taille.
- **Une coupure de réseau se voit aussitôt**, et le tableau repart dès le retour. Un visiteur retrouve le texte refusé dans une fenêtre, avec **Remettre dans l’objet** si personne n’a changé cet objet entre-temps.
- **Une invitation survit à la connexion.** Après s’être connectée, la personne voit le nom du tableau, son rôle et le compte utilisé, puis choisit **Rejoindre**.

**Si vous venez de `63cd282` ou d’avant**, ceci était déjà dans `7fd81ed` :

- **On voit bouger les objets des autres** pendant qu’ils les déplacent, et plus seulement quand ils les lâchent. Rien ne s’enregistre avant le lâcher. Un visiteur dont le lien dit **Peut voir** ne voit pas ces gestes, ni personne pendant un mode privé.
- **Un post-it de texte simple glissé sur un tableau dynamique devient une ligne de ce tableau.** Un seul `Ctrl+Z` le rend. Un post-it vide, verrouillé, relié, étiqueté ou mis en forme reste un post-it.
- **Présenter suit le plan, seul ou à plusieurs.** Quand quelqu’un choisit **Faire suivre**, chacun reçoit **Rejoindre la présentation** et peut quitter à tout moment.
- **Le lien visiteur reste le même** quand le propriétaire change son droit. Un visiteur qui passe à **Peut voir** garde le tableau ouvert et perd ses outils.
- **Un lien visiteur peut durer plus longtemps.** Sur un tableau personnel : un mois si l’on ne choisit rien, un an au plus. Dans une organisation : sept jours au plus, tant que son propriétaire n’a pas relevé ce maximum. Vérifier la date dans **Partager**.
- **Des points paraissent autour d’un objet choisi**, même pendant qu’on y écrit. En tirer un relie l’objet à un autre ; `Ctrl+Z` retire la liaison et garde le texte. Pour ne plus les voir, aller dans le panneau **Formes**.

**Si vous venez d’une version encore plus ancienne**, ceci était déjà dans `63cd282` :

**Les autres voient maintenant votre texte pendant que vous l’écrivez**, avec un contour et votre nom. Rien ne se voit pendant un mode privé, ni dans une étape masquée du plan. Pour écrire sans être vu : **Options du tableau › Affichage**, décocher **Partager mon curseur**.

**Le mode privé couvre plus de choses.** Textes, formes, lignes et dessins y sont privés, comme les post-it, et maintenant images et tableaux de cellules, jusqu’à 200 objets par personne. Une fenêtre l’explique à chacun : il faut appuyer sur **J’ai compris** avant de continuer. Cartes, zones, documents et gomme attendent la fin. Images et tableaux comptent pour 8 Mo par personne et 32 Mo par manche. Si l’un d’eux n’a pas pu partir avant la fin, un bandeau propose de le poser ou de l’abandonner.

**Un vote s’annonce par une fenêtre chez chacun.** **Commencer à voter** y fait entrer ; **Plus tard** laisse travailler. La barre dit combien de personnes votent encore, sans les nommer.

**L’animateur peut retenir les vues sur la sienne.** Chacun peut en sortir par **Quitter**, ou en appuyant deux fois sur `Échap`.

**Un objet verrouillé montre un petit cadenas quand on le choisit, et tout éditeur peut le déverrouiller** par la barre, ou choisir **Tout déverrouiller** au clic droit. Seul le verrou réservé aux animateurs résiste : au clic droit sur l’objet, **Verrouiller › Seuls les animateurs peuvent déverrouiller**.

**Déposer un document le partage.** PDF, Word, Excel, PowerPoint et sons deviennent des tuiles que les membres du tableau peuvent ouvrir ou télécharger. Canevif ne cherche pas les virus. Les documents à macros sont refusés. Un visiteur sans compte n’ouvre aucun fichier.

**Un visiteur sans compte dont le lien dit « Peut modifier » a presque les mêmes outils qu’un membre.** Il déplace, modifie et supprime tout objet qui n’est pas verrouillé, y compris ceux des autres. Un lien « Peut voir » ne permet que de lire. C’est nouveau si vous venez de `21e63d8` ou de `856a63a`.

**Une étape masquée du plan est un rideau, pas une protection.** Les membres et les visiteurs qui peuvent modifier en reçoivent le contenu. Ne rien y mettre de confidentiel.

**Une aide au placement est allumée pour tous.** Des repères paraissent quand on déplace un objet, et il s’y aligne. Tenir `Ctrl` pendant le geste la suspend.

**Si vous venez de `856a63a`** : le menu « Animer » est réservé au propriétaire du tableau et aux animateurs qu’il désigne (**Personnes**, son nom, **Peut animer**), pour ce tableau seulement. Les réactions posées sur les post-it deviennent signées, y compris celles d’avant ; le réglage qui retire ces noms est dans les [consignes d’exploitation](runbook.md).

## Pourquoi mettre à jour

**Ni `c2e490e`, ni `7d206f3` n’ont de défaut de sécurité connu qui oblige à les quitter**, sauf sur un PC Windows où `c2e490e` a été installée avec le serveur Caddy : [ce serveur a une faille connue](#essayer-sur-un-pc-windows-avec-docker), et cette version s’en passe. Depuis `c2e490e`, cette version corrige surtout des gênes relevées à l’usage : copie posée par-dessus, vue perdue en quittant un tableau, curseurs saccadés, icône floue une fois recadrée. Depuis `7d206f3`, elle ajoute aussi l’anglais, la zone qui emporte tout, le dernier éditeur partout et l’IA.

**`7fd81ed` non plus.** En venir corrige surtout des gênes d’atelier : images privées perdues si l’onglet se fermait, vote annoncé avec deux à trois secondes de retard, frappe rapide qui se perdait, coupures de réseau muettes.

**`63cd282` laisse voir trois textes pendant un mode privé** : celui d’une grille liée, les sous-titres d’une vidéo, et une zone préparée que l’on révèle. Corrigé ici. D’ici là, ne rien y écrire de sensible pendant une manche.

**Les préversions `e45dd7c`, `21e63d8` et `856a63a` ont des défauts de sécurité corrigés ici.** Mettre à jour dès que possible, surtout si des visiteurs ou des personnes que vous connaissez peu y ont accès.

| Défaut | `e45dd7c` | `21e63d8` | `856a63a` |
|---|---|---|---|
| Une personne connectée peut ralentir le serveur pour tout le monde | Oui | Oui | Oui |
| Une image piégée peut ralentir la page de ceux qui ouvrent le tableau | Oui | Oui | Oui |
| Pendant un mode privé, une image envoyée par une page en retard ou modifiée se montre à tous | Oui | Oui | Oui |
| Pendant un mode privé sans auteurs, un texte commencé avant la manche garde sa place, qui peut désigner son auteur | Oui, lu dans le code | Non vérifié | Non vérifié |

Les trois premières lignes ont été essayées sur le code de chaque version. Un quatrième défaut corrigé, le retour d’un administrateur retiré, ne les touche pas : elles n’ont pas plusieurs administrateurs. Tant que la mise à jour n’est pas faite : **pas de mode privé sensible, et pas de lien visiteur qui permet d’écrire.**

## Mettre à jour

La base garde son format : aucune migration n’est demandée. Conserver le volume (le disque des données), le nœud (la machine qui le porte), l’adresse, les cookies et les réglages SSO.

Il faut un terminal Bash avec `sha256sum`, `unzip`, `jq`, `skopeo`, `oc` et Node.js 24. Garder le même terminal du début à la fin, et copier les blocs un par un. **Passer au suivant seulement si la dernière ligne affiche `Vérifié`.**

### 1. Avant de commencer

Dans la version en place, **terminer les votes, les questions et les modes privés en cours**, dans chaque tableau. La mise à jour n’a pas été essayée pendant l’un d’eux.

**Si vous venez de `21e63d8` ou de `856a63a`, retirer aussi les liens visiteurs qui permettent d’écrire**, dans **Partager**. Sinon, ceux qui les ont reçus pourront modifier et supprimer les objets des autres. Créer un nouveau lien après la mise à jour si c’est ce que vous voulez.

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

**Les liens visiteurs sont maintenant permis par défaut** dans le modèle, en lecture comme en modification. Rien ne s’ouvre tant que le propriétaire d’un tableau n’a pas créé de lien ; dans un espace, il faut aussi l’accord de son propriétaire. Pour les refuser partout, remplacer les deux `1` ci-dessus par `0`. Retirer la ligne ne suffit plus.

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

Pour une installation déjà en mode roulant, ce qui est le cas de `856a63a`, de `f71e6d6`, de `21e63d8`, de `e45dd7c`, de `63cd282`, de `7fd81ed`, de `7d206f3` et de `c2e490e` installées avec leur guide :

```bash
node openshift/render-rolling.mjs --phase update --node "${NODE:?}" < "$BASE" > canevif-roulant.json
oc -n "$PROJET_ESSAI" apply --dry-run=server -f canevif-roulant.json
oc -n "$PROJET_ESSAI" apply -f canevif-roulant.json
oc -n "$PROJET_ESSAI" rollout status deployment/monapp --timeout=5m
curl --fail --silent --show-error "https://$ROUTE_HOST/api/ready"
```

Pour un volume neuf, appliquer `"$BASE"` à la place de `canevif-roulant.json`. Pour une installation classique, ou plus ancienne que `2c14539`, suivre [les étapes de passage au mode roulant](rolling.md) : elles demandent une courte maintenance.

Pour brancher une IA, ajouter son rendu en dernier, sur le manifeste que vous alliez appliquer : [Brancher une IA](ia-installation.md). Cela peut attendre : Canevif marche sans.

**Depuis `c2e490e`, ni le modèle OpenShift, ni les réglages ne changent** : reprendre les mêmes valeurs suffit. Ne pas poser `MONAPP_HTTPS` : ce réglage neuf sert à un Canevif sans proxy, comme sous Windows. Sur OpenShift, la route chiffre déjà les échanges, et Canevif refuse ce réglage en mode roulant.

**La base reste SQLite.** Rien à faire pour cela. PostgreSQL est une option à essayer à part : [ce qu’il faut savoir](#postgresql-une-option-à-essayer).

**Demander ensuite à tout le monde de recharger la page.** Un onglet déjà ouvert garde l’ancienne interface : il montre droit un objet tourné, et peut défaire un réglage qu’il ne connaît pas, comme une ligne figée.

### Mesurer l’interruption

En mode roulant, le nouveau pod démarre avant que l’ancien s’arrête. **Cela reste à vérifier sur votre cluster**, une fois, pendant l’étape 5. Il faut deux personnes et cinq minutes.

1. Dans un second terminal, lancer cette boucle avant d’appliquer le manifeste. Elle interroge Canevif deux fois par seconde et n’écrit que les refus :

   ```sh
   while sleep 0.5; do
     CODE="$(curl --silent --output /dev/null --max-time 5 --write-out '%{http_code}' "https://${ROUTE_HOST:?}/api/ready")"
     [ "$CODE" = 200 ] || echo "$(date +%T) $CODE"
   done | tee interruption.txt
   ```

2. Ouvrir le même tableau d’essai dans deux navigateurs, avec deux comptes. Chacun écrit dans son post-it, sans s’arrêter, pendant le remplacement.
3. Quand `rollout status` a fini, arrêter la boucle avec `Ctrl+C`.

| À noter | Attendu |
|---|---|
| Lignes dans `interruption.txt` | Aucune, ou quelques-unes à la suite. Noter la première et la dernière heure |
| Durée de la perte du direct dans chaque navigateur | Une coupure courte, une ou deux fois, puis **En direct** revient seul |
| Textes écrits pendant le remplacement | Présents des deux côtés après rechargement |

Avec cette préversion, sur une machine d’essai et avec une sonde dix fois par seconde : aucune demande refusée sur 13 892, en 24 remplacements. Avec `c2e490e`, une seule sur 21 996, en 74 remplacements. La liaison en direct a coupé une ou deux fois par personne, pendant moins d’une demi-seconde, et aucun texte n’a été perdu.

**La cause de ce refus est corrigée ici.** En s’arrêtant, l’ancien Canevif fermait ses connexions inutilisées. Si le routeur envoyait une demande sur l’une d’elles au même instant, il répondait « 502 ». L’ancien Canevif prévient maintenant le routeur un court instant avant de fermer. Mais c’est la version que l’on quitte qui doit savoir le faire : **cette mise à jour-ci peut encore donner un refus isolé**, les suivantes ne devraient plus. Recharger la page suffit.

Ce que ce mode ne couvre pas :

- les deux pods tournent sur le même nœud, celui du volume : une panne ou une maintenance de ce nœud arrête Canevif ;
- un appel audio ou vidéo en cours est coupé ;
- un changement de structure de la base demande un arrêt, comme l’installation de l’administration générale ;
- le premier passage au mode roulant demande une courte maintenance.

## Essayer sur un PC Windows, avec Docker

Il faut Docker Desktop, démarré, avec les conteneurs Linux, et une fenêtre PowerShell. Tout est dans le ZIP : le PC peut rester sans Internet. Canevif s’ouvre sur <https://localhost:8443>, depuis ce PC seulement, avec les liens visiteurs et l’administration générale.

**Installer ou mettre à jour : les mêmes lignes.** Se placer dans le dossier du ZIP téléchargé.

```powershell
Expand-Archive canevif-essai-@COURT@.zip -DestinationPath canevif-@COURT@
Set-Location canevif-@COURT@
powershell -ExecutionPolicy Bypass -File .\canevif.ps1
```

Le script vérifie les fichiers, copie vos données dans ce dossier, garde le volume `canevif-donnees` et vos réglages, puis démarre la nouvelle version. **Si une étape échoue, il remet l’installation d’avant.** Après une coupure du PC, relancer la même commande.

- **Le navigateur avertit que le certificat est inconnu** : il a été fabriqué sur ce PC. Choisir **Avancé**, puis continuer.
- **Qui administre ?** Le script le demande à la fin. Ouvrir Canevif, créer votre compte si besoin, puis taper son adresse. Cette personne voit le nom et l’adresse de tous les comptes, mais aucun tableau. Sans réponse, personne n’est désigné. Pour le faire plus tard : la même commande, suivie de `-Administrer`.
- **Vous aviez déjà installé le HTTPS avec le serveur Caddy ?** L’adresse et votre connexion ne changent pas, mais le navigateur avertit une fois de plus. Canevif sert maintenant le HTTPS lui-même. L’ancien serveur est arrêté et gardé pour le retour, avec son volume `canevif-https` : il ne contient aucun tableau, seulement ses certificats et leurs clés. `-Retour` depuis cette installation relance l’ancien Caddy, pour ce PC seulement. **Ne pas rester sur l’ancienne version après un retour** : ce serveur a une faille connue, et un programme de ce PC peut s’en servir pour le ralentir fortement.
- **Vous veniez de `http://localhost:4173` ?** L’adresse change : se reconnecter, et renvoyer les liens déjà donnés.
- **Une copie de vos comptes et de vos tableaux reste dans le dossier à chaque mise à jour, retour ou changement de réglage.** Éviter un dossier synchronisé, OneDrive par exemple, et supprimer les copies anciennes.

**Ne jamais lancer `docker volume rm canevif-donnees`** : cette commande efface tout.

**Revenir à la version d’avant**, avec vos données d’aujourd’hui. La même commande ramène ensuite à la nouvelle. Si l’autre version était plus ouverte au réseau, le script s’arrête et demande d’ajouter `-Rouvrir`. Lire d’abord [ce que le retour change](#revenir-à-la-version-davant).

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Retour
```

### Inviter depuis un autre PC du même réseau

Par défaut, seul ce PC ouvre Canevif. Cette commande l’ouvre au réseau, sous le nom du PC :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Reseau $env:COMPUTERNAME
```

L’adresse devient `https://nom-du-pc:8443`, y compris sur ce PC ; les liens déjà donnés sont à renvoyer. Si Windows demande une autorisation pour Docker, n’accepter que les **réseaux privés**. Si l’autre PC ne trouve pas ce nom, relancer avec l’adresse du PC, par exemple `-Reseau 192.168.1.20` ; `ipconfig` la donne. Puis, dans **Partager**, copier le lien et l’envoyer.

Désigner d’abord la personne qui administre : une fois Canevif ouvert, quelqu’un d’autre pourrait créer un compte à son adresse, que Canevif ne vérifie pas.

**Ce que cela expose :**

- **Tout le réseau atteint la page de connexion, et chacun peut y créer un compte.** Un compte ne voit que ses tableaux et ceux qu’on partage avec lui. Une fois les comptes utiles créés, fermer l’inscription avec la commande ci-dessous ; `-Inscription ouverte` la rouvre. Les visiteurs entrent toujours par leur lien.
- **Chaque personne verra l’avertissement du certificat.** Les échanges sont chiffrés, mais rien ne prouve à l’autre PC qu’il parle au bon. Ne pas le faire sur un réseau public.
- **Quelqu’un du réseau peut ralentir Canevif**, même sans compte, en ouvrant beaucoup de connexions. Refermer après l’atelier.
- **Canevif voit tout le monde sous une seule adresse** : beaucoup de mots de passe faux peuvent faire patienter tout le monde.
- **Canevif reste ouvert sur chaque réseau où ce PC se branche**, VPN compris, même après un redémarrage ou une mise à jour. Le refermer avant d’emporter un portable.
- N’ouvrir aucun port de la box ou du routeur vers ce PC : cette installation n’est pas faite pour Internet.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Inscription fermee
```

Refermer Canevif aux autres PC :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Reseau localhost
```

### Avec une IA compatible OpenAI

Le modèle peut tourner sur ce PC, par exemple avec Ollama, ou ailleurs sur le réseau. Sa clé va dans un fichier, jamais dans la commande. Si votre serveur n’en demande pas, écrire un mot quelconque. **Si l’IA est déjà branchée, il n’y a rien à faire** : la mise à jour la garde.

**1. Écrire la clé**, dans le dossier de `canevif.ps1`. Elle s’affiche pendant la frappe.

```powershell
Read-Host 'Cle du serveur IA' | Set-Content -NoNewline -Encoding ascii cle-ia.txt
```

**2. Donner l’adresse et le modèle.** Remplacer `votre-modele` par le nom que le serveur connaît. Pour une IA **sur ce PC**, Docker l’appelle `host.docker.internal` ; 11434 est le port d’Ollama :

```powershell
$adresse = 'http://host.docker.internal:11434/v1'
$modele = 'votre-modele'
```

Pour une IA **ailleurs**, mettre son adresse, par exemple `https://llm.exemple.fr/v1`, ou `http://192.168.1.50:8000/v1` sur votre réseau. Sans HTTPS, seule une adresse du réseau interne est acceptée. L’adresse finit presque toujours par `/v1`.

**3. Redémarrer Canevif avec l’IA.** Les données restent en place.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -IaAdresse $adresse -IaModele $modele -IaCle cle-ia.txt
```

**4. Vérifier.** La réponse finit par « L’IA est prête. » ou dit ce qui manque. Aucun contenu de tableau n’est envoyé.

```powershell
docker exec canevif node server/ai/check.mjs
```

Si la connexion est refusée alors que le modèle tourne sur ce PC, il n’écoute peut-être que lui-même : avec Ollama, régler la variable Windows `OLLAMA_HOST` à `0.0.0.0`, puis relancer Ollama. Garder `cle-ia.txt` à sa place : Canevif le relit à chaque demande. Pour retirer l’IA, ajouter `-SansIa` à la commande d’installation. [Tous les réglages](ia-installation.md).

**Ce qui a été essayé** : ces commandes, à la suite, dans PowerShell 7 **sous Linux**, avec la vraie image : installation neuve, mise à jour depuis `7d206f3` et `c2e490e`, échec et coupure provoqués à chaque étape, retour, et une IA imitée. La syntaxe a été contrôlée pour Windows PowerShell 5.1. **Pas essayé** : Windows, Docker Desktop, son pare-feu, un deuxième PC, les droits du fichier de clé sous Windows, un vrai modèle.

### PostgreSQL, une option à essayer

Canevif garde ses données dans un fichier SQLite, et **c’est ce qu’il faut continuer d’utiliser**. PostgreSQL prépare le jour où plusieurs Canevif serviront la même installation. Aujourd’hui, il n’apporte rien de visible, et il est plus lent : à 120 personnes sur un tableau, une modification est confirmée en une demi-seconde environ, contre un dixième avec SQLite.

L’essai ci-dessous part d’une **base vide**, à côté de la vôtre, qu’il ne touche pas. Il faut Internet : Docker télécharge PostgreSQL 16, environ 170 Mo. Rester dans le dossier de `canevif.ps1`.

**1. Arrêter le Canevif habituel, puis démarrer l’autre** à la même adresse, en HTTPS et avec les liens visiteurs. Passer la première ligne si aucun Canevif ne tourne. Il faut Docker Compose 2.24.4 ou plus récent : `docker compose version` le dit.

```powershell
docker stop --time 40 canevif
```

```powershell
$env:CANEVIF_IMAGE = 'canevif:recette-@COURT@'
docker tag $env:CANEVIF_IMAGE canevif-postgres-monapp
docker compose -p canevif-postgres -f compose.yaml -f compose.postgres.yaml -f compose.https.yaml up --detach --no-build --wait
```

Ouvrir <https://localhost:8443> et créer un compte d’essai : les vôtres n’y sont pas. Le navigateur avertit de nouveau pour le certificat. Les mots de passe de la base se fabriquent seuls.

**2. Arrêter l’essai et retrouver le Canevif habituel**, avec vos données.

```powershell
docker compose -p canevif-postgres -f compose.yaml -f compose.postgres.yaml -f compose.https.yaml stop
docker start canevif
```

**Reprendre une base SQLite est possible, à sens unique** : une base passée à PostgreSQL ne revient pas à SQLite. Essayé avec une petite base inventée, jamais avec de vraies données. **Ne pas le faire sur vos tableaux pour un simple essai.** Une fois sur PostgreSQL, on ne peut pas non plus revenir à une version d’avant de Canevif, qui ne connaît que SQLite.

Sur OpenShift, le rendu existe mais n’a jamais tourné sur un vrai cluster, et il refuse le mode roulant. Reprise, sauvegarde et OpenShift : [Canevif sur PostgreSQL](postgresql.md).

**Ce qui a été essayé** : ces commandes dans PowerShell 7 **sous Linux** ; avec l’image de ce paquet et PostgreSQL 16, une séance à deux personnes, une coupure de la base, une sauvegarde rendue et la reprise d’une base inventée.

## Quoi essayer, dans l’ordre

Prévoir deux personnes, ou deux navigateurs avec deux comptes, et une fenêtre privée pour le visiteur. Les premières étapes servent aux suivantes. **Vous avez déjà essayé `c2e490e` ?** Aller droit aux étapes 30 à 39, ce qui est nouveau.

1. **Accueil et salons.** Créer un tableau sans lui donner de nom, puis le renommer. Créer un salon, y déplacer le tableau, le dupliquer : la copie reste dans le salon. Chercher un tableau par un mot de son nom.
2. **Déplacer et lire de loin.** Sans rien de choisi, poser trois post-it (`N`) et en glisser un près des autres : des repères paraissent. Glisser avec `Alt` pour en faire une copie. Aller jusqu’au bord de l’écran : la vue suit. Dézoomer jusqu’au bout, 5 % : le texte reste écrit, puis chaque ligne devient un trait. Aucun post-it ne doit paraître vide. Donner à un post-it un papier bleu nuit : son texte passe en blanc.
3. **Coller et déposer.** Glisser plusieurs images ensemble, puis un PDF et un fichier Word, depuis votre ordinateur. Double-cliquer sur le PDF pour le lire, puis essayer **Extraire les pages** et `Ctrl+Z`. Copier une liste mise en forme depuis Word ou une page web, puis `Ctrl+V`.
4. **Lien en carte.** Coller une adresse web : elle devient une carte, avec un bouton **Ouvrir**.
5. **Tableaux de cellules.** En créer un, tirer une ligne pour changer une largeur, ajouter une colonne avec **+**, mettre une cellule en gras avec un fond, y coller une plage venue d’un tableur. Au clic droit dans une cellule, figer la première ligne, puis masquer une ligne et la rendre. Poser ensuite un **Tableau dynamique**, choisir **Suivre des tâches**, donner un état à deux lignes, ajouter la vue **Colonnes** et glisser une carte. Tirer une liaison d’un post-it vers une cellule.
6. **Zones et grilles.** Choisir des post-it, clic droit, **Ajouter à › Zone**. La passer en grille, y poser un texte, supprimer un post-it, annuler. Supprimer la zone : choisir de garder ou non son contenu. Dans **Tableaux et zones**, poser un **Planificateur** et glisser un post-it d’une colonne à l’autre : son étiquette suit.
7. **Visiteur.** Sur un tableau personnel, hors d’un salon, lancer un vote (**Animer › Vote**). Dans **Partager**, choisir **Peut modifier** pour **Toute autre personne avec le lien**. Ouvrir le lien dans la fenêtre privée, choisir un nom et un animal, écrire, voter, réagir avec le bouton du bas. Terminer le vote. Sans fermer la fenêtre du visiteur, passer le lien à **Peut voir** : ses outils disparaissent, l’adresse reste la même.
8. **Partage.** La fenêtre **Partager** est plus courte : inviter, qui a accès, accès par le lien, **Copier le lien**. Inviter un collègue par son nom. Canevif n’envoie pas de courriel : il faut lui transmettre le lien. Sur le tableau du salon, essayer **Accès par le lien** : **Restreint**, puis **Membres de** votre espace de travail. Un lien pour visiteur y demande d’abord un réglage de l’administration de l’espace et la connexion d’entreprise.
9. **À deux.** Déplacer un post-it lentement : l’autre personne le voit avancer. Écrire chacun dans un post-it : le texte de l’autre paraît pendant qu’il tape. Écrire en même temps dans le même : les deux textes sont réunis, et un message le dit. Cliquer sur l’avatar de l’autre pour suivre sa vue.
10. **Commenter.** Sans rien de choisi, outil **Commentaire** (`C`) : en poser un sur un objet, un autre dans le vide, puis répondre.
11. **Plan et présentation.** Ouvrir le plan, choisir un objet, **Ajouter la sélection**, puis recommencer avec un autre objet. Masquer une étape, la révéler, puis **Présenter**. Appuyer sur **Faire suivre** : l’autre personne rejoint. Essayer **Passer la main**.
12. **Mode privé.** Le lancer pendant que l’autre personne écrit : la suite de son texte ne doit pas paraître chez vous. Poser un texte, une forme, une image et un tableau ; double-cliquer dans une case pour y écrire. Recharger la page : tout est encore là. L’autre personne ne voit que des contours. Révéler à la fin. Restent visibles de tous : étiquettes, commentaires, titre du tableau, consignes du plan et jalons.
13. **Vote.** **Animer › Vote › Lancer un vote**, essayer **Une partie du tableau**, voter, terminer, lire les résultats. Avec un ou deux votants, le résultat peut révéler le choix de chacun ; un message le dit.
14. **Exporter et retrouver.** `Ctrl+E` ouvre toutes les formes d’export. Dans **Options du tableau › Historique des versions**, enregistrer une version, supprimer un objet, puis le récupérer depuis cette version.
15. **Dessiner et tourner.** Dessiner (`D`), effacer une partie d’un trait à la gomme, terminer. Tourner le croquis, puis une forme, en tirant juste à l’extérieur d’un coin.
16. **Carte mentale.** Écrire l’idée centrale, `Tab` pour une sous-idée, `Entrée` pour une idée voisine. Glisser une branche sur une autre idée. La supprimer, puis annuler.
17. **Actions, aide et clavier.** Ouvrir la fenêtre des actions (l’éclair, en haut à gauche) et écrire « ajouter 10 post-it ». Ouvrir l’aide, puis la liste des raccourcis. Parcourir les objets avec `Alt+→`.
18. **Téléphone.** Refaire les étapes 2, 7 et 13 sur un vrai téléphone : aucun n’a servi pendant nos essais. Laisser le doigt appuyé sur un objet, puis choisir **Choisir plusieurs**. Ajouter une photo.
19. **Relier en écrivant.** Écrire dans un post-it et, sans en sortir, tirer un des points qui l’entourent vers un autre objet. Le texte reste, la liaison se pose.
20. **Administration générale**, si l’exploitation l’a installée : [les étapes](#administration-générale).
21. **Verrou réservé aux animateurs.** Au clic droit sur une image, **Verrouiller › Seuls les animateurs peuvent déverrouiller**. L’autre personne ne peut plus la libérer. Chez vous, essayer **Déplacer sans déverrouiller**, puis **Supprimer malgré le verrou** et `Ctrl+Z` : elle revient verrouillée.
22. **Façonner un trait.** Relier deux formes par un trait coudé, le choisir et tirer un segment. **Tracé automatique** lui rend son premier dessin. Poser une forme sur le chemin d’un trait non façonné : il la contourne.
23. **Écrire vite.** Créer des post-it à la suite avec `Tab`, en écrivant sans attendre, accents compris : rien ne doit manquer.
24. **Invitation.** Ouvrir un lien d’invitation dans un navigateur sans session, se connecter : l’écran **Votre invitation** revient, et rien n’est accepté avant **Rejoindre**.
25. **Coupure.** Couper le réseau quelques secondes : la page le dit aussitôt, puis repart seule.
26. **Zone et carte mentale.** Dessiner une zone (`F`) autour de la carte de l’étape 16, puis déplacer la zone : la carte suit. Ajouter une idée avec `Tab` : elle suit aussi. Glisser ensuite la carte dans la grille de l’étape 6, puis déplacer la grille : tout suit.
27. **Dernier éditeur.** Choisir une forme, une carte et une image, puis **Afficher le dernier éditeur** dans la barre ou au clic droit. Les masquer de la même façon.
28. **IA, si elle est branchée.** Choisir cinq post-it, **IA › Regrouper par thème**, changer un titre, poser, puis `Ctrl+Z`. En haut de la barre de gauche, ouvrir **Assistant IA** : essayer **Idées en post-it**, **Compte rendu** et **Question**.
29. **À deux langues.** Vous en français, l’autre personne en anglais, sur le même tableau : écrire, voter, ouvrir les menus. Chacun lit Canevif dans sa langue, et les textes du tableau ne changent pas. Refaire l’étape 7 avec un visiteur en anglais.
30. **Reprendre où l’on était.** Zoomer dans un coin du tableau, revenir à l’accueil, rouvrir le tableau : même endroit, même zoom. Recharger la page : pareil. Avec l’autre compte, le tableau s’ouvre à sa propre place.
31. **Dupliquer.** Choisir un post-it, puis `Ctrl+D` trois fois : une rangée régulière, rien par-dessus. Recommencer avec plusieurs objets choisis, puis avec une zone et son contenu. `Ctrl+Z` retire une copie à la fois.
32. **Créer la suite.** Choisir un post-it et passer sur un de ses points : un aperçu pâle paraît. Cliquer : un post-it vide se pose à côté, relié, prêt à écrire. Tirer un point dans le vide : choisir **Même objet**, un autre post-it, une forme, ou **Garder libre**.
33. **Sans animer.** Après un vote terminé, ouvrir **Vote** chez l’autre personne et chez un visiteur : **Afficher la page de résultats**, puis **Afficher les votes**. Chez un visiteur qui peut modifier, **Présenter** : votre écran ne bouge pas. Avec `C`, il commente un post-it.
34. **Fluidité.** À deux, bouger la souris, déplacer un post-it, utiliser le pointeur laser, suivre la vue de l’autre : le mouvement est régulier.
35. **Modèles.** À l’accueil, ouvrir les **Modèles**. Choisir un but, puis une façon de travailler, chercher « rétro » ou « risques », créer un tableau et y modifier un texte.
36. **Recadrer une icône.** Poser une icône, la recadrer, zoomer à 400 % : elle reste nette. Changer sa couleur : le cadrage reste. La recadrer de nouveau, puis **Image entière** : elle revient complète.
37. **Réactions de loin.** Survoler un post-it, **Ajouter une réaction**, puis dézoomer : la pastille suit l’échelle et reste jusqu’à 30 %. La survoler donne les noms.
38. **Verrou discret.** Verrouiller deux objets : au repos, aucun cadenas. En choisir un : le cadenas paraît, et sa barre le déverrouille. Tracer un cadre autour des deux seuls : il les prend. Tracer un cadre qui touche aussi un objet libre : il laisse les verrouillés. Avec `Ctrl+Maj`, il prend tout.
39. **`Maj`+clic sur un tableau.** Choisir un post-it, puis `Maj`+clic sur le bord d’un tableau de cellules : les deux sont choisis. Recommencer : le tableau est retiré.

Pour chaque point qui ne va pas, noter l’étape, ce qui était attendu et ce qui s’est passé. Une capture suffit souvent.

## Ce qui change à l’écran

**Nouveau depuis `c2e490e`**

- **Dernière vue** : 100 tableaux par compte, dans le navigateur ; pour un visiteur, le temps de sa visite. Rien ne part au serveur. Un lien vers un objet ou un commentaire passe avant.
- **Dupliquer** : la même place par `Ctrl+D`, par le menu, pour un membre ou un visiteur. Dans une zone, la copie se met dessous si la droite est trop étroite. Dans une grille, elle se range comme avant.
- **Réactions des post-it** : visibles de plus loin, jusqu’à 480 post-it à l’écran. Celles qui ne tiennent pas passent à la ligne. La lecture est aussi plus rapide sur un grand tableau.
- **Verrous** : cadenas à la sélection seulement, sur le coin de l’objet. Un cadre qui ne touche que des objets verrouillés les prend ; s’il touche aussi un objet libre, il les laisse. `Ctrl+Maj`+glisser prend tout. Les réactions d’un post-it verrouillé sont au clic droit.
- **Points de liaison** : un clic crée la suite, sans question. Un glisser dans le vide montre **Même objet**, les post-it et toutes les formes.
- **Vote** : un menu en haut à droite pour qui n’anime pas ; au téléphone, dans le menu de l’avatar ou **Plus de commandes**. Qui anime garde **Animer › Vote**.
- **Visiteur** : **Présenter** sur son écran, outil **Commentaire**. Une étape masquée n’y est pas annoncée.
- **Modèles** : 28 au lieu de 3, en français et en anglais, rangés par but (fixer un cap, organiser, trouver des idées, faire le bilan…) et par façon de travailler : Agile, Design thinking, Gestion de projet, Services aux usagers. La recherche accepte des mots voisins.
- **Icônes et émojis recadrés** : nets à tout zoom et dans les exports. Le bouton de couleur d’une icône reste. **Photos** : recadrer deux fois ne les abîme plus.
- **À plusieurs** : mouvements lissés, et envoyés plus vite jusqu’à 40 personnes sur un tableau.
- **Partager** : si Canevif s’ouvre en HTTP, la fenêtre dit que les liens sans compte demandent HTTPS.
- **Accueil** : la page d’un espace s’appelle **Administration de l’espace**, pour ne plus la confondre avec **Administration générale**.
- **Menus** : un sous-menu ne s’ouvre plus tout seul sous une souris immobile.
- **Windows** : une seule commande installe tout, en HTTPS, avec les liens visiteurs et l’administration générale. [Marche à suivre](#essayer-sur-un-pc-windows-avec-docker).

**Déjà dans `c2e490e`, nouveau si vous venez de `7d206f3`**

- **Anglais** : toute l’interface, les messages du serveur, les fichiers exportés, l’aide et l’entrée des visiteurs. Une zone créée en anglais s’appelle « Area » pour tout le monde : c’est du contenu.
- **Zones** : elles prennent et emportent tout type d’objet, dont une carte mentale entière, en grille aussi, membres et visiteurs compris.
- **Dernier éditeur** : sur tous les types d’objets, plus seulement les post-it.
- **Thèmes de couleurs** : aussi pour des textes, dont ils changent le fond, mêlés ou non à d’autres objets. Un seul `Ctrl+Z` les rend.
- **Tableaux de cellules et tableaux dynamiques** : clic droit sur un trait, un bord, un bouton **+**, l’en-tête ou la barre. Dans le champ du nom, c’est toujours le menu du navigateur.
- **IA**, absente tant que l’exploitation ne l’a pas branchée : [ce qu’elle fait](#lia-si-elle-est-branchée). Une proposition s’écrit dans la langue des textes choisis ; une création, dans celle de la demande. Non vérifié avec un vrai modèle.
- **Liens visiteurs** : permis par défaut dans le modèle OpenShift.
- **Safari** : le clavier garde sa place après un `Échap` très rapide.

**Déjà dans `7d206f3`, nouveau si vous venez de `7fd81ed`**

- **Mode privé** : images et tableaux de cellules, gardés par le serveur jusqu’à la révélation. Dans un tableau privé, on écrit le texte des cases ; couleurs, liens et colonnes se règlent après.
- **Verrou des animateurs** sur presque tous les types d’objets, avec **Déplacer sans déverrouiller** et **Supprimer malgré le verrou**.
- **Traits coudés façonnés à la main**, à la souris, au doigt ou avec les flèches du clavier ; bouts attachés n’importe où sur le bord ; angles arrondis ; contournement automatique d’une forme.
- **Texte des formes** toujours entier, et taille **Auto**. « ? », « ! », « : » et « ; » ne restent plus seuls sur une ligne.
- **Sélection qui contient une zone** : une seule poignée agrandit la zone et tout son contenu.
- **Frappe** : accent composé, dictée, émoji ou collage commencés pendant un enregistrement arrivent en entier.
- **Gomme** : le trait disparaît pendant le geste. **Molette** : elle fait avancer le tableau même au-dessus d’un texte ou d’un tableau dynamique.
- **Planificateur** : une seule étape dans la présentation, et une diapositive entièrement modifiable en PowerPoint.
- **Consigne d’une étape du plan** : gras, italique, souligné, listes à puces ou numérotées, par les boutons au-dessus du champ ou `Ctrl+B`, `Ctrl+I`, `Ctrl+U`. Les participants la voient mise en forme. Un collage n’y garde que son texte.
- **Thèmes de couleurs** : aussi pour des formes et des zones, mêlées ou non à des post-it. Un seul `Ctrl+Z` les rend. Pas proposés si la sélection contient un texte.
- **Icônes** : une seule liste, avec ses titres de catégorie, et les chiffres de 0 à 9 en carré. **Importer** : une recherche, par nom de fichier, extension ou mot voisin (« photo », « tableur »).
- **Images** : un SVG collé reste net jusqu’à 400 %. L’export PNG va jusqu’à 14 000 pixels de côté sous Chrome et Edge, avec au moins 8 Go de mémoire ; 8 192 ailleurs.
- **Export Visio** : traits coudés acceptés. **Copie liée** d’une zone : courbes, bouts et tirets fidèles.
- **Salons** : étoile de favori, filtre **Favoris**, et une description de 300 caractères.
- **Partager › Réglages avancés** en trois onglets : **Lien visiteur**, **Invitations**, **Tableau**.
- **À plusieurs** : couleurs différentes pour les personnes présentes, tant qu’il en reste.
- **Session finie** : la page de connexion le dit. Une coupure pendant son renouvellement ne déconnecte plus.

**Déjà dans `7fd81ed`, nouveau si vous venez de `63cd282`**

- **À plusieurs** : les objets bougent en direct chez tout le monde. Ce qu’on ajoute sans viser se pose à côté de l’existant, plus dessus.
- **Tableau dynamique** : départ guidé (tâches, décisions, idées, ou vide), colonnes de type texte, choix, case, date ou personne, tri, vue **Colonnes** où l’on glisse les cartes d’un état à l’autre.
- **Tableau simple** : plus grand à la pose, comme dans Mural ; jusqu’à 100 lignes et 26 colonnes.
- **Liaison vers une cellule** : elle suit la cellule quand les lignes ou les colonnes changent.
- **Modèles** : recherche et favoris. **Publier comme modèle**, dans le menu du tableau, garde les vôtres, pour vous ou pour un espace. Un texte confidentiel écrit dans le tableau y est repris.
- **Présenter** : un seul bouton, une barre courte, **Faire suivre**, **Passer la main**. Le plan se compose depuis son volet : choisir un objet, puis **Ajouter la sélection**.
- **Panneaux** : tous les émojis avec recherche en français, 26 formes d’organigramme, 19 bulles, flèches et bannières, 28 symboles d’infrastructure. Titre et paragraphe neufs sont plus grands.
- **Icônes et émojis** nets à toute taille, aussi dans les exports SVG et PDF. Les émojis posés avant restent des images : les poser de nouveau pour les avoir nets.
- **Changer de type** propose toutes les formes. **Surligner** : une partie d’un texte, cinq couleurs, menu **Format du texte**.
- **Menu du tableau** plus court, une seule fenêtre **Réglages du tableau**, neige, vignettes dans le journal et récupération d’un lot en un geste.
- **Mode concentration** : les barres se retirent, `Échap` les rend.
- **Personnes** : une page entière pour le propriétaire, avec recherche, droits et retraits en lot, export CSV. **Partager › Réglages avancés** lit une liste d’adresses en CSV.
- **Mon compte** : une page avec profil, navigation, notifications, espaces et sessions. Un nouveau tableau naît dans l’espace choisi.
- **Zones** : posées ou agrandies sur des post-it, elles les prennent, grilles comprises.
- **Points de liaison** : visibles autour de l’objet choisi, aussi pendant la saisie. L’interrupteur est dans le panneau **Formes** ; il est rallumé pour tout le monde.
- **Texte gardé** : après un rechargement, un membre retrouve pendant deux heures le texte qu’il écrivait.
- **Administration générale**, éteinte au départ : une page pour les personnes désignées par l’exploitation, avec la règle des liens visiteurs, les espaces, les comptes et un journal. [Comment l’ouvrir](#administration-générale).
- **Visiteurs sous connexion obligatoire** : c’est nouveau, et il faut d’abord [une commande de l’exploitation](#ouvrir-un-lien-visiteur-quand-la-connexion-est-obligatoire).

**Déjà dans `63cd282`, nouveau si vous venez de `e45dd7c`**

- **À plusieurs** : texte des autres pendant la frappe, réactions en direct avec neuf émojis, confettis, pointeur laser, minuteur que l’on prolonge.
- **Documents** : tuiles pour PDF, Word, Excel, PowerPoint et sons, avec la première page des PDF. 8 Mo par fichier, 50 fichiers et 40 Mo par tableau.
- **Dessin** : un croquis entier est un seul objet, la gomme efface ce qu’elle touche, un marqueur s’ajoute.
- **Tourner** toute forme, image, icône, croquis ou groupe, à la souris ou par **Rotation…** au clavier. Zones, tableaux, documents et cartes mentales ne tournent pas.
- **Cartes mentales** : boutons autour des idées, touches `Tab` et `Entrée`, branches repliées, étiquettes sur les branches, branche rattachée ailleurs d’un glissé.
- **Planificateur** : trois colonnes qui rangent les post-it et tiennent leur étiquette.
- **Lire de loin** : le texte reste écrit jusque vers 14 %, puis chaque ligne devient un trait. On peut dézoomer jusqu’à 5 %.
- **Tableaux de cellules** : ils emportent les objets posés dessus quand on les déplace, copie ou supprime. Lignes et colonnes figées ou masquées, adresses web à ouvrir d’un clic.
- **Encre lisible** : le texte s’écrit en foncé sur un papier clair, en blanc ou en noir sur un papier foncé, y compris sur les objets déjà créés. Une couleur choisie à la main reste ; **Automatique** revient à ce réglage.
- **Post-it** : bouton de réaction, au survol. **Vider le contenu** efface aussi la taille et le style choisis ; la couleur reste. **Passer au croquis** remplace le texte, **Revenir au texte** remplace le croquis.
- **Lecture** : texte jusqu’à la taille 256, opacité dans chaque couleur, texte trop long estompé, zoom sur un post-it, dernier éditeur.
- **Verrous** : cadenas à la sélection, message quand un objet refuse de bouger, **Tout déverrouiller**.
- **Fenêtre des actions** : elle comprend « ajouter 10 post-it », « ranger en ligne » ou « minuteur 5 minutes ».
- **Recherche** de formes en français, et recherche plus rapide dans les grandes installations.
- **Administration** : retirer un membre en choisissant qui reçoit ses tableaux, annuler les invitations en attente, **Voir mes espaces**.
- **Liaisons et formes** : six bouts au choix, tirets espacés, courbe à tirer par son milieu ; cylindre, nuage et bulles. Un croquis peut devenir une étape du plan.
- **Partager** : une petite fenêtre. Le propriétaire y recopie le lien visiteur à tout moment. **Copier le lien** donne un seul lien : une personne qui a accès entre avec son compte, une autre en visiteur si vous l’avez permis. Liste des personnes et **Réglages avancés** s’ouvrent à part.
- **Venir de Mural** : un outil à part lit vos tableaux Mural, puis Canevif les importe, pour vous ou pour un espace entier. **Il n’a jamais été essayé contre le vrai Mural.** Les dessins à main levée et les grilles ne sont pas repris. Lire d’abord les conditions de Mural, puis commencer par deux ou trois tableaux sans enjeu. Marche à suivre : [guide](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/operations/migration-mural.md).

**Déjà dans `e45dd7c`, nouveau si vous venez de `21e63d8`**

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
- **Écrire à deux au même endroit** : les mots de chacun restent. Si les deux ont changé le même mot, le second texte revient à son auteur dans une fenêtre, à copier.

**Déjà dans `21e63d8`, nouveau si vous venez de `856a63a`**

- **Tableau** : outils dans une barre à part, commandes de l’objet au-dessus de lui, menu du tableau sous son titre, zoom et vue d’ensemble en bas.
- **Écrire directement** sur un objet choisi. **Coller du texte** en post-it, en tableau ou en paragraphes.
- **Étiquettes** en couleur, **icônes** avec recherche en français, **bibliothèque** de contenu, **légende** d’image.
- **Animer** réunit minuteur, mode privé, vote sur les objets, verrouillage, outils à masquer et pointeur laser, avec plusieurs animateurs.
- **Administration** en six rubriques, et guide de démarrage au premier tableau.

Sur les tableaux venus de `856a63a`, les textes courts des post-it en taille automatique s’affichent plus petits. Rien n’est changé dans le contenu.

## L’IA, si elle est branchée

Canevif parle à un serveur compatible OpenAI que vous choisissez. Sans réglage, l’interface n’en montre aucune trace. [La brancher](ia-installation.md), ou [sur un PC](#avec-une-ia-compatible-openai).

| Où | Quoi | Ce qui part |
|---|---|---|
| Objets choisis, bouton **IA** de leur barre | Résumer, regrouper par thème ou par ton, proposer un titre, corriger l’orthographe, réécrire, raccourcir, traduire | Le texte de ces objets |
| Un nœud de carte mentale choisi, **IA › Prolonger la branche** | Des sous-idées | Ce nœud, ceux qui mènent à lui et ses sous-nœuds |
| **Assistant IA**, en haut de la barre de gauche ; au téléphone, dans **Plus d’outils** | Post-it, carte mentale, schéma, organigramme ou tableau | Votre demande seule |
| **Assistant IA › Compte rendu** ou **Question** | Un compte rendu à relire, ou une réponse avec renvoi aux objets | Le texte de tout le tableau que vous voyez, et les totaux des trois derniers votes terminés |

- **Ne part jamais** : un contenu de mode privé, une étape qui vous est masquée, une carte liée venue d’un autre tableau, l’auteur d’un objet, un commentaire, une image. Un nom écrit dans un texte part avec lui.
- **L’IA se trompe parfois.** Relire avant de poser. Tout se retire avec `Ctrl+Z`.
- **Pendant un mode privé**, elle est refusée.
- **Dans un espace**, son propriétaire peut la couper, ou l’interdire pour certaines classifications, dans **Administration de l’espace › Données et classification**.
- **Hors d’un espace**, elle est permise dès qu’elle est branchée. Pour la refuser, l’exploitation règle `MONAPP_AI_PERSONAL_BOARDS` à `0`.

## Ouvrir un lien visiteur quand la connexion est obligatoire

**Nouveau depuis `63cd282`.** Ces étapes ne servent que si un espace impose la connexion d’entreprise. Sans cela, un tableau personnel n’a besoin que de l’étape 5. À faire dans cet ordre :

| | Qui | Où | Quoi |
|---|---|---|---|
| 1 | Exploitation | Manifeste, étape 3 de la mise à jour | `MONAPP_VISITOR_LINKS` et `MONAPP_VISITOR_CONTRIBUTION` à 1, avec HTTPS |
| 2 | Exploitation | Terminal, instance arrêtée | La commande ci-dessous |
| 3 | Propriétaire de l’espace, identité vérifiée | **Administration de l’espace › Partage et visiteurs** | Dans **Visiteurs et connexion obligatoire**, cocher **Autoriser les visiteurs alors que la connexion de l’organisation est obligatoire**, enregistrer et confirmer. Dans **Liens visiteurs de l’organisation**, choisir **Lecture et contribution**, cocher les classifications, enregistrer |
| 4 | Propriétaire de l’espace, puis du tableau | **Administration de l’espace › Données et classification**, puis le tableau | Publier au moins une classification, puis donner au tableau une de celles qui sont ouvertes |
| 5 | Propriétaire du tableau | **Partager** | Choisir un droit pour **Toute autre personne avec le lien**, puis **Copier le lien** |

```sh
node scripts/migrate-workspace-administration.mjs --db "$MONAPP_DB" --backup <fichier nouveau> --legacy-drained --rollback-ready
```

**Conséquence de cette commande : le retour se complique vers `63cd282` ou une version d’avant.** Elle refuse alors de démarrer en mode roulant ; elle ne démarre qu’en mode classique, et ferme ces liens. `c2e490e`, `7d206f3` et `7fd81ed` démarrent dans les deux modes. Préparation et retour : [administration à plusieurs](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/operations/administration-avancee.md).

Ce parcours a été joué en entier avec l’image de ce paquet, face à un fournisseur d’identité imité. Qui tient le lien entre alors sans passer par la connexion d’entreprise, sur ce seul tableau.

## Administration générale

Il y a deux administrations :

- **celle d’un espace**, pour son propriétaire : ouvrir l’espace depuis l’accueil, puis **Administration de l’espace** ;
- **l’administration générale**, pour toute l’installation. Elle n’existe pas tant que l’exploitation ne l’a pas installée ; sous Windows, `canevif.ps1` s’en charge.

Pour installer la seconde, arrêter l’instance et sauvegarder la base (étape 4 de la mise à jour), puis :

1. Installer le contrat. Sans `--application`, rien de cette page n’est installé.

   ```sh
   node scripts/migrate-workspace-administration.mjs --db "$MONAPP_DB" --backup <fichier nouveau> --legacy-drained --rollback-ready --application
   ```

2. Désigner une personne qui a déjà un compte, puis redémarrer. **Elle verra le nom et l’adresse de tous les comptes**, mais aucun tableau.

   ```sh
   node server/manage-accounts.mjs administrator --email <adresse> --add
   ```

3. Cette personne recharge la page, puis ouvre **Administration générale** en bas de la colonne de gauche de l’accueil.
4. Essayer : limiter les liens visiteurs à la lecture, suspendre un compte d’essai, le réactiver, lire le journal.

Si un démarrage annonce un contrat abîmé, arrêter l’instance, sauvegarder, lancer `node server/manage-accounts.mjs administrator --repair`, puis redémarrer. Une table perdue demande une sauvegarde saine.

**Le retour se complique ici aussi, vers `63cd282` ou une version d’avant.** Elle démarre en mode classique : la page disparaît, les suspensions et les limites des liens tiennent, mais chacun peut de nouveau créer un espace. En mode roulant, elle refuse de démarrer. `c2e490e`, `7d206f3` et `7fd81ed` démarrent dans les deux modes. [Détail](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/operations/administration-generale.md).

## Défauts connus

Il n’est pas utile de les signaler.

**Un contenu se perd**

- **Page rechargée pendant une saisie** : un membre retrouve son texte pendant deux heures, dans le même navigateur. Ce n’est pas le cas d’un visiteur, d’un tableau protégé par l’organisation, ni d’un commentaire pas encore envoyé. *En attendant* : cliquer à côté de l’objet avant de recharger.

**Une commande surprend**

- **Nombre de votants** : il se met à jour chez les autres en une à deux secondes. Le début et la fin du vote, eux, arrivent presque aussitôt.
- **Verrou des animateurs** : une grille verrouillée ne se supprime pas sans être déverrouillée ; un document ou un tableau au texte mis en forme non plus.
- **Même compte sur deux appareils, hors ligne** : si chacun écrit dans le même tableau privé, le dernier envoi l’emporte.
- **Images privées** : au-delà de 8 Mo par personne ou de 32 Mo pour toute la manche, elles sont refusées avec un message.
- **Révéler une manche pleine d’images** : elles arrivent en plusieurs fois, en quelques secondes. Si le serveur s’arrête au milieu, le reste demeure privé et la manche ouverte. *En attendant* : cliquer de nouveau **Tout révéler**, rien ne se perd ni ne se double.
- **Visiteur et tableau très lourd** : au-delà de 16 Mo de contenu, un tableau ne s’ouvre plus par lien visiteur. Une manche pleine d’images, une fois révélée, suffit à le dépasser.
- **`Ctrl+D` deux fois sur le même original** : si l’on revient choisir l’original, la seconde copie se pose exactement sur la première. *En attendant* : la déplacer. Après un `Ctrl+D`, c’est la copie qui est choisie, et la rangée continue.
- **Points de liaison au clavier** : la suite se crée à la souris ou au doigt seulement.
- **Icône recadrée avec une version d’avant** : elle reste floue. *En attendant* : la recadrer de nouveau et valider sans rien changer. Une copie faite avec l’ancienne version reste une image.
- **Réactions sur une vue très large** : au-delà de 480 post-it à l’écran, les suivants n’ont pas de pastille. *En attendant* : zoomer.
- **Votes vus par un lien en lecture** : ils se mettent à jour toutes les 20 secondes.
- **Grand SVG recadré** : au-delà de 1 400 points, élargir de nouveau le cadre plus tard n’est pas possible. `Ctrl+Z` juste après rend l’image entière.
- **Frappe très rapide** : ce qui est tapé pendant un enregistrement ne s’affiche qu’une fois la réponse arrivée. S’il ne peut aller nulle part, il revient dans **Texte non ajouté**.
- **Réseau annoncé présent mais qui ne passe plus** : la page l’apprend toujours tard.
- **Planificateur en PowerPoint modifiable** : le contour tireté ou pointillé d’une colonne devient plein. Une colonne retirée du plan part quand même avec son planificateur.
- **Consigne d’une étape** : pas de liste dans une liste. Une consigne déjà écrite dont les lignes commencent par « 1. » s’affiche en liste. Sous Firefox, un style coupé juste avant Entrée peut revenir à la ligne suivante.
- **Long texte d’un visiteur** : au-delà d’environ 1 000 caractères, moins avec beaucoup d’accents ou d’émojis, les autres ne le voient qu’une fois enregistré, pas pendant la frappe.
- **Couleur d’un visiteur** : celle de l’écran d’entrée peut différer de celle du tableau.
- **Molette sur un tableau de cellules** : elle ne fait rien quand le pointeur est juste sur la ligne qui sépare deux rangées. *En attendant* : déplacer un peu le pointeur.
- **Paragraphe neuf** : sur un poste sans la police Inter, il peut paraître aussi gras qu’un titre, et **Gras** n’y change alors rien de visible.
- **Tableau dynamique au téléphone** : avec deux vues, **Agrandir** et le menu du tableau peuvent sortir de l’écran. *En attendant* : zoomer ou déplacer la vue.
- **Mode privé lancé pendant qu’une personne écrit** : son texte passe dans un objet privé. Dans un mode privé sans auteurs, il est posé ailleurs, et la vue le suit : sa place aurait dit qui l’a écrit. C’est voulu. Raccourcir un texte commun ou trier un tableau de cellules est refusé jusqu’à la fin de la manche.
- **Tableau créé depuis une version enregistrée** : il naît hors du salon. Le déplacer ensuite.
- **Planificateur** : une note verrouillée empêche ses voisines de quitter leur colonne. Renommer une étiquette ne renomme pas la colonne.
- **Ligne figée** : quand on a fait défiler un tableau de cellules, les poignées du bord disparaissent jusqu’au retour en haut.
- **Mot de passe oublié** : personne ne peut revenir seul dans son compte. L’exploitation donne un mot de passe provisoire avec une [commande du serveur](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/operations/sso-installation.md).
- **Objet créé ou feuille importée au-dessus d’un tableau** : il entre dans une cellule, et le tableau grandit autour de lui. C’est voulu, mais une feuille importée peut doubler la taille du tableau. *En attendant* : se placer sur un endroit vide avant d’importer, ou annuler.
- **Image de plus de 20 millions de pixels** : elle est refusée. Si le tableau en contenait déjà une, elle garde sa place mais ne s’affiche plus. *En attendant* : la réduire, puis la poser de nouveau.
- **Très grands tableaux** : avec 5 000 objets reliés entre eux, déplacer la vue est moins fluide qu’avant sous Chrome et Edge (29 millièmes de seconde par image, contre 17), et zoomer est plus lent dans Safari. C’est le prix du texte visible de loin.
- **Safari** : déplacer la vue y est peu fluide, d’après les essais avec son moteur.

- **Refus très rare pendant cette mise à jour** : un message d’erreur isolé au moment où l’ancien Canevif s’arrête. Corrigé pour les mises à jour suivantes. *En attendant* : recommencer le geste ou recharger la page.
- **Anglais, restes de français** : la petite image d’un tableau à l’accueil garde « Étape masquée ». Un tableau affiché dans un autre site suit la langue du navigateur, pas votre choix.
- **Visiteur et planificateur** : un visiteur ne déplace pas une zone qui entoure un planificateur.
- **Visiteur et carte rangée dans une grille** : il ne peut pas y ajouter d’idée.
- **IA et grand tableau** : tout n’est pas toujours lu. Le volet dit combien d’objets l’ont été.
- **IA au téléphone** : montrer un objet ferme le volet. **Plus d’outils › Assistant IA** rend la proposition. Une correction faite après cette réouverture se perd si l’on ferme par la croix.
- **IA et étape masquée** : une réponse déjà reçue reste lisible si l’animateur masque ensuite l’étape dont elle parle. Ce qu’elle cite ne s’ouvre plus.

**Corrigé depuis `c2e490e`** : la copie posée sur l’original ; les réactions qui disparaissaient trop tôt en dézoomant ; `Maj`+clic sur le bord d’un tableau, qui perdait le reste de la sélection ; les curseurs saccadés ; l’icône floue et sans couleur une fois recadrée ; le sous-menu qui s’ouvrait seul ; sous Safari, une demande à l’IA qui ne s’arrêtait pas quand on l’annulait ; la première lettre perdue en écrivant très vite dans un objet tout juste créé ; des totaux de vote qui comptaient, chez un visiteur, les voix d’un contenu masqué.

**Corrigé depuis `7d206f3`** : la zone, puis la grille, qui laissaient une carte mentale sur place ; le menu du navigateur au clic droit sur les traits et les bords d’un tableau ; le clavier perdu sous Safari après un `Échap` donné juste après l’ouverture d’une fenêtre ; le bouton **Plus d’outils** vide chez un visiteur.

**Corrigé depuis `7fd81ed`** : la page qui ralentissait au fil d’une longue séance ; le tableau figé plusieurs secondes quand on révélait beaucoup d’images ; l’image ou le tableau ajouté pendant une manche, perdu si l’onglet se fermait ; le vote annoncé en retard ; le texte coupé dans une forme ; la liaison qui traversait une forme ; la phrase d’un visiteur invisible après une manche ; la deuxième coche dans le menu des espaces.

**Corrigé depuis `63cd282`** : pendant un mode privé, le texte d’une grille liée, des sous-titres d’une vidéo et d’une zone préparée que l’on révèle ne se voit plus avant la fin de la manche.

**Corrigé depuis `e45dd7c`** : les textes qui disparaissaient en dézoomant, le texte illisible sur un papier foncé, `Ctrl+Z` qui ne retirait pas les pages d’un PDF, le verrou posé au même instant par deux personnes, le tableau « Hors ligne » après beaucoup d’images lourdes, le clavier absent du premier champ des fenêtres, et le texte fini hors ligne qui se perdait quand le droit avait changé.

## Pendant la mise à jour

Pendant quelques instants, les deux images servent le même tableau. **Le verrou réservé aux animateurs n’y tient pas pour les nouveaux types** : une personne encore reliée à `7fd81ed` ou à une version d’avant peut lever celui d’une image, d’un tableau ou d’une zone. Une personne encore reliée à l’ancienne peut se voir refuser une modification, par exemple sur une grille qui contient autre chose que des post-it. Elle peut aussi voir une étape masquée du plan.

Il n’y a rien à réparer : recharger la page une fois la mise à jour finie. Pendant ce temps, éviter de lancer un vote ou un mode privé, et de changer les fonds d’un tableau de cellules ou le plan de présentation.

## Revenir à la version d’avant

Revenir n’efface rien par soi-même. Certains gestes faits ensuite sous l’ancienne version perdent un réglage. À faire avant, dans chaque tableau concerné :

1. **Ne plus lancer de mode privé sensible après le retour.** `63cd282` et les versions d’avant ont des [défauts de sécurité](#pourquoi-mettre-à-jour) corrigés depuis.
2. **Terminer le vote en cours et le mode privé.** Sinon, une version plus ancienne que `7d206f3` montre les textes, formes et dessins privés comme des post-it, et les publie ainsi pour de bon si la manche s’y termine. **Une image ou un tableau privé y devient un post-it vide.** Terminer la manche sous l’ancienne version perd son contenu pour de bon ; la laisser ouverte le garde, et la nouvelle version le rend.
3. **Enregistrer une version** des tableaux importants, dans **Options du tableau › Historique des versions**.
4. **Récupérer ce qui a été supprimé par erreur** dans les 30 dernières minutes, dans **Options du tableau › Journal d’activité**, liste **Suppressions récupérables** : l’ancienne version ne sait pas toujours le rendre.

5. **Noter les objets au verrou réservé aux animateurs.** `c2e490e` et `7d206f3` le respectent. Aucune version plus ancienne ne connaît ce verrou pour une image, un tableau, une zone, un rectangle, un trait, une carte ou un document : tout éditeur peut le lever. Pour protéger un tableau pendant le retour, passer les éditeurs en lecture dans **Partager**.

Pour revenir à `21e63d8` ou à `856a63a`, faire aussi ceci :

6. **Étapes masquées du plan : l’ancienne version en montre le contenu à tout le monde**, même à un visiteur en lecture seule. Le plus simple est de couper tous les liens visiteurs pendant le retour, comme indiqué plus bas. Les membres du tableau, eux, verront ce contenu.
7. **Accès par le lien, « Membres de » : le remettre sur « Restreint »** s’il doit rester fermé. L’ancienne version n’ouvre plus par ce lien, mais il se rouvre tout seul quand la nouvelle revient.
8. **Grilles qui contiennent autre chose que des post-it : sortir ces objets de la grille**, cartes mentales et zones libres comprises, surtout pour revenir à `856a63a`.
9. **Annuler les invitations en attente** dont vous ne voulez plus, dans **Partager** : `856a63a` ne sait pas le faire.

Ensuite :

1. Faire une sauvegarde, comme à l’étape 4 de la mise à jour.
2. Se placer dans le dossier du paquet de l’ancienne version, qui contient son propre modèle, et reprendre l’image relevée à l’étape 1 :

   ```bash
   cd "${PAQUET_ANCIEN:?Dossier du paquet de la version d’avant}"
   DIGEST="${ANCIENNE##*@}"
   [[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] && echo 'Vérifié' || echo 'ARRÊTER : écrire DIGEST=sha256:… avec la valeur notée'
   ```

3. Refaire les étapes 3 et 5 dans ce dossier. **Vers `21e63d8` ou `856a63a`, écrire à l’étape 3 `MONAPP_VISITOR_LINKS=0` et `MONAPP_VISITOR_CONTRIBUTION=0`** pour couper tous les liens visiteurs : essayé, un visiteur ne reçoit alors plus rien. Les liens encore valables remarchent quand ces réglages repassent à 1.

Le retour a été essayé avec les vraies images, dans les deux sens, vers `c2e490e`, `7d206f3`, `7fd81ed`, `63cd282`, `e45dd7c`, `21e63d8` et `856a63a`.

**Vers toutes les versions, `c2e490e` comprise**

| Ce que vous aviez fait | Sous l’ancienne version | Quand la nouvelle revient |
|---|---|---|
| Icône ou émoji recadré | Une image ordinaire : cadrage et couleur gardés, un peu floue de près, sans bouton de couleur | Net de nouveau, avec sa couleur et **Image entière**. Recadré de nouveau là-bas, il reste une image |
| Tableau créé depuis un modèle neuf | Des objets ordinaires, tous modifiables | Rien ne change |
| Endroit où l’on avait quitté un tableau | Le tableau s’ouvre à sa vue de départ | Chacun retrouve sa vue, s’il ne s’est pas déconnecté |
| Modèle publié dans une catégorie neuve, comme **Agile** | Avec `7fd81ed` ou plus récent, il reste dans la liste et sert encore. Plus ancien : absent | Il retrouve sa catégorie |
| Réaction posée sur un post-it | Gardée, mais cachée sous 55 % d’échelle | Visible de nouveau |
| Menu **Vote** sans animer, **Présenter** d’un visiteur | Absents | Ils reviennent |

Vers `c2e490e`, c’est tout : un mode privé ou un vote en cours s’y retrouve tel quel. Le terminer avant reste plus prudent.

**Vers `7d206f3` et les versions d’avant**

| Ce que vous aviez fait | Sous l’ancienne version | Quand la nouvelle revient |
|---|---|---|
| Carte mentale rangée dans une grille | Elle suit la grille. La tirer seule est refusé | Tout se déplace de nouveau |
| Zone libre rangée dans une grille | Elle suit la grille, mais **ce qu’elle contient reste sur place**. Rien n’est effacé | Le contenu appartient toujours à cette zone, à l’endroit où il est resté. Le remettre à la main |
| Langue choisie | Tout est en français | L’anglais revient |
| Zone ou liste créée en anglais | Ses mots restent en anglais | Rien ne change |
| Carte mentale rangée dans une zone libre | Avec `7d206f3`, la carte suit encore cette zone. Une zone dessinée là-bas ne prend plus de carte | Rien ne change |
| Objet posé par l’IA | Un objet ordinaire | Rien ne change |
| Dernier éditeur affiché sous autre chose qu’un post-it | Absent | Il revient. Un objet modifié là-bas affiche **Attribution indisponible** |
| IA branchée | Absente | Elle revient |

Avec `21e63d8` et `856a63a`, une grille qui contient une carte ou une zone libre ne se déplace pas du tout. Avec `856a63a`, le tableau ne se duplique pas.

Vers `7d206f3`, rien d’autre : un mode privé ou un vote en cours s’y retrouve tel quel.

**Vers `7fd81ed`, `63cd282`, `e45dd7c`, `21e63d8` ou `856a63a`**

| Ce que vous aviez fait | Sous l’ancienne version | Quand la nouvelle revient |
|---|---|---|
| Verrou réservé aux animateurs, sur une image, un tableau, une zone, un rectangle, un trait, une carte ou un document | Verrou ordinaire : **tout éditeur peut le lever** | Il retrouve son niveau s’il n’a pas été levé. Levé là-bas, l’objet reste libre |
| Même verrou sur un post-it, un texte ou une ellipse | Il tient | Il tient |
| Image ou tableau privé, manche laissée ouverte | Post-it vide chez son auteur, contour chez les autres. Le contenu ne se montre à personne | Le contenu revient à son auteur, puis se révèle |
| Image ou tableau privé, texte écrit là-bas dans le post-it vide qui le remplace | Un post-it ordinaire, toujours privé | Le texte reste, **l’image ou le tableau est perdu** |
| Image ou tableau privé, manche terminée là-bas | Post-it vide, publié ainsi | **Contenu perdu.** Les post-it vides restent |
| Trait coudé façonné | Tracé ordinaire | Le tracé façonné revient, même si un objet relié a bougé |
| Salon décrit ou favori | Ni description, ni étoile | Tout revient |
| Consigne d’étape mise en forme | Texte simple ; les listes se lisent, avec leurs « • » et leurs numéros | La mise en forme revient, **sauf si le plan a été modifié là-bas** : ajouter, retirer ou déplacer une seule étape efface gras, italique et souligné de toutes les consignes. Le texte et les listes restent |
| Chiffre en carré posé depuis les icônes | Montré, sans pouvoir changer sa couleur | Sa couleur se change de nouveau |

**Vers `63cd282`, `e45dd7c`, `21e63d8` ou `856a63a`**

| Ce que vous aviez fait | Sous l’ancienne version | Quand la nouvelle revient |
|---|---|---|
| Tableau de plus de 24 lignes ou 10 colonnes | Contenu brut dans une seule cellule. Impossible d’y écrire. **Ne pas le supprimer** : rien ne le rendrait sur place | Tout se relit |
| Tableau dynamique | Tableau ordinaire, sans types ni vue **Colonnes** | Nom, types et vues reviennent, sauf si un fond ou l’aspect du tableau y a été changé : ils sont alors perdus |
| Liaison vers une cellule | Reliée au bord du tableau. Y déplacer un bout perd la cellule | Elle vise de nouveau sa cellule, ou celle qui a pris sa place si des lignes ont changé |
| Texte surligné | Sans surlignage | Il revient là où le texte n’a pas changé |
| Modèle publié | Absent, sans rien bloquer | Il revient |
| Lien visiteur de plus de sept jours | Il marche toujours | Rien ne change |
| Droit d’un lien visiteur changé sans le recréer | **Le lien n’ouvre plus.** En créer un autre | Le lien d’origine rouvre, s’il n’a pas été remplacé |
| Administration générale ou à plusieurs, installée par l’exploitation | Démarre en mode classique seulement ; refuse en mode roulant. Les suspensions tiennent | Tout revient |

**Vers `e45dd7c`, `21e63d8` ou `856a63a`**

| Ce que vous aviez fait | Sous l’ancienne version | Quand la nouvelle revient |
|---|---|---|
| Forme, image ou croquis tourné | Affiché droit. Une forme tournée ne se copie pas | L’angle revient |
| Étiquette d’une branche, libellé glissé le long d’une liaison | Étiquette invisible, libellé au milieu. L’objet ne se copie pas | Tout revient |
| Cylindre, nuage, bulle ; bout, tirets espacés ou courbe tirée d’une liaison | Montré comme un rectangle, une ellipse, une flèche ou une courbe simple. Ne se copie pas | Tout revient |
| L’un de ces objets, supprimé | L’ancienne version ne sait pas le récupérer | Récupérable, dans les 30 minutes de la suppression |
| Document en tuile | Montré comme une vidéo, avec son nom. Le fichier reste lisible | La tuile revient |
| Planificateur | Colonnes gardées, mais une étiquette ne suit plus son post-it | L’étiquette se corrige au prochain déplacement |
| Ligne figée ou masquée | Rien n’est figé, tout est montré | Le réglage revient, sauf si l’aspect du tableau a été changé |
| Texte de taille 256, couleur translucide | Gardés | Gardés |
| Texte blanc sur un papier foncé, en couleur automatique | Encre foncée, difficile à lire. Rien n’est changé | Le blanc revient |
| Inscription refermée (réglage SSO) | **Elle se rouvre** | Elle se referme |

Avec `856a63a`, un tableau qui contient un planificateur ne se duplique pas et ses versions ne se rouvrent pas.

**Vers `21e63d8` ou `856a63a`**

Sous ces versions, **ne pas faire ces trois gestes** :

- **changer le fond d’une cellule** : cela efface les largeurs, les hauteurs et la mise en forme de tout le tableau de cellules ;
- **modifier le plan de présentation** : ses étapes masquées cessent de l’être, même quand la nouvelle version revient ;
- **supprimer un post-it d’une grille qui contient autre chose** : la grille peut rester bloquée au retour de la nouvelle version, et ses objets se retrouvent déplacés. Y supprimer un autre post-it la débloque.

L’effet du changement de fond a été vérifié avec le code de `21e63d8`, pas à l’écran.

| Ce que vous aviez fait | Sous l’ancienne version | Quand la nouvelle revient |
|---|---|---|
| Tableau de cellules mis en forme | Lignes de même hauteur, texte ordinaire | Tout revient, sauf si un fond a été changé |
| Grille avec autre chose que des post-it | Impossible à déplacer. Avec `856a63a`, le tableau entier ne se duplique pas et ses versions ne se rouvrent pas | Elle se déplace de nouveau |
| Zone neuve | Titre au-dessus | Titre à l’intérieur |
| Lien en carte | Affiché, sans bouton **Ouvrir** | Le bouton revient |
| Étape masquée | **Visible de tous** | Masquée, si le plan n’a pas changé |
| Commentaire posé dans le vide | Gardé | Gardé, à sa place |
| Accès par le lien, « Membres de » | Le lien ne fait plus entrer personne ; ceux qui sont déjà entrés restent | Le lien refait entrer |
| Visiteur en lecture seule | Il lit toujours, étapes masquées comprises, sauf si les liens sont coupés | Il lit, sans les étapes masquées |
| Canevas borné | Le cadre peut paraître à un autre endroit (lu dans le code, non essayé) | Il reprend sa place, si ses dimensions n’ont pas changé |

**Vers `856a63a` seulement**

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

- **Visiteur** : pas de recherche, pas d’import ni de lecture de fichier autre qu’une image, pas de réaction sur un post-it, pas de **Plus d’outils**, pas de modèles, pas de panneau qui réunit tous les commentaires.
- **SVG importé** : il devient une image, nette jusqu’à 400 % à sa taille de pose.
- **Liens en carte** : ni image ni titre lus sur le site, pas de vidéo jouée sur place.
- **Frappe** : le texte d’un collègue paraît sans sa mise en forme ; elle arrive quand il a fini.
- **Mode privé** : dans un tableau privé, on écrit le texte des cases ; leurs couleurs et leurs liens se règlent après la révélation.
- **Documents** : pas d’aperçu pour Word, Excel et PowerPoint.
- **Invitations** : aucun courriel n’est envoyé.
- **Versions** : vingt au plus sous un nom. Canevif en garde aussi tout seul, 90 par tableau et 90 jours au plus : un contenu supprimé peut donc y rester.
- **PDF** : le texte y est une image ; il ne se cherche pas et ne se copie pas.

## Taille d’une installation

Cent vingt personnes ont travaillé ensemble sur un tableau de 5 000 objets, avec 20 visiteurs, pendant cinq minutes : aucune modification perdue, et chacune arrivait chez les autres en moins d’un dixième de seconde, dix-neuf fois sur vingt. C’étaient des clients d’essai et une seule vraie page, sur une même machine, sans réseau.

Un espace de travail accepte 200 membres, 200 tableaux actifs et 20 salons ; l’annuaire, 2 000 groupes de 2 000 membres. Une base inventée de 45 000 comptes et 200 000 tableaux a été mesurée : la recherche répond en moins de 40 millisecondes, et une instance est à l’aise jusqu’à 1 000 personnes connectées ensemble. Ces mesures viennent d’une machine d’essai, pas de votre OpenShift : commencer par un groupe pilote. [Détail des mesures](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/operations/capacite.md).

## Laissé désactivé

Cette préversion n’active rien de nouveau dans la base, et PostgreSQL reste une option. Restent désactivés jusqu’à votre décision : l’entrée d’une personne extérieure à l’espace par l’accès général (« Toute personne ayant un compte »), et quatre réglages techniques, à laisser tels quels : l’historique visiteur V13, le verrou d’animation V3, le nouveau compteur des réactions et le style des liaisons de carte mentale. Conditions et commandes : [mises à jour](rolling.md).

Restent aussi éteintes l’[administration générale](#administration-générale) et l’**administration à plusieurs** : administrateurs, invités, désactivation d’un membre, fichiers fermés aux invités, couleurs de l’espace. **Ne pas les activer pour un simple essai** : ensuite, une installation en mode roulant ne peut plus revenir à `63cd282` ni à une version d’avant, qui refusent de démarrer. À lire avant de décider : [administration à plusieurs](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/operations/administration-avancee.md).

@CONTROLES@
