# Lot 84 · T99 — Plus rien au nom « monapp »

**But.** Retour du propriétaire, le 26 décembre, après la mise à jour vers la onzième préversion (`17b1daa`) : deux ConfigMaps gardaient l’ancien nom sur son Docker Desktop. Ce qui ne sert plus doit partir seul ; ce qui contient des données, seulement sur demande.

## Ce qui restait

Relevé sur un vrai cluster jetable `kind`, images et ZIP officiels, `4b484701` puis `17b1daab` : tous les types d’objets de l’espace, leur contenu, et les disques du cluster.

| Objet | Un pod | Plusieurs pods | Sert encore ? | Désormais |
|---|---|---|---|---|
| ConfigMaps `monapp-postgres-mfb4hfc25d` et `monapp-postgres-sauvegarde-k48ckdhfd8` | oui | oui | Non | Part seul |
| ConfigMap `canevif-gm59b2hk25` ou `canevif-42thdd5t95` : réglages `MONAPP_*` de la dixième | oui | oui | Non | Part seul |
| Secret `monapp-postgres-tls`, certificat de l’ancienne base | oui | oui | Non : `-Retour` en refait un | Part seul |
| Volumes `monapp-postgres`, `monapp-postgres-sauvegarde` et leurs disques | oui | oui | Secours du retour ; comptes et tableaux du jour du passage | Reste ; part avec `-EffacerAncienNom` |
| Volume `monapp-data` et son disque | oui | n’existe pas | Secours du retour ; clé des liens visiteurs | Reste ; part avec `-EffacerAncienNom` |

Aucun Service, règle réseau, compte de service, rôle, annotation, Deployment, StatefulSet ou CronJob ne gardait l’ancien nom.

Avec Docker : le conteneur arrêté `canevif-app-monapp-1`, qui part seul, et les volumes `canevif-app_monapp-data` et `canevif-app_monapp-cles`, qui restent. La base n’a jamais changé de volume.

**La cause.** Le script efface l’ancienne version par ses étiquettes `monapp…`, or toutes ses ConfigMaps étaient étiquetées `canevif`. Le défaut est plus large : chaque version nomme ses réglages d’après leur contenu, et aucune n’effaçait ceux d’avant.

## Ce qui change

- **Après chaque mise à jour et chaque retour réussis**, `canevif-kubernetes.ps1` et `canevif.ps1` retirent ce qui ne sert plus, et le disent. Qui a déjà la onzième en profite à la mise à jour suivante. Une liste fermée de noms, et jamais un objet cité par un programme de l’espace. Un échec de ce rangement ne fait pas échouer la mise à jour.
- **`-EffacerAncienNom`**, dans les deux scripts, efface les volumes. `scripts/passage-ancien-nom.sh effacer` et `docker effacer` font de même ailleurs, avec l’ancienne installation arrêtée : là, rien ne part seul, car c’est elle que `revenir` relance.
- **`-Retour` refait le certificat** qui a pu partir.

`-EffacerAncienNom` refuse si : Canevif ne répond pas entièrement ; un retour ou une mise à jour n’est pas terminé ; les données d’aujourd’hui sont notées ailleurs ; un programme de l’ancienne version est là ; un programme cite un ancien volume ; la base en service n’est pas dans le volume `canevif-postgres`, est incomplète, n’a aucun compte ou ne descend pas de l’ancienne (identifiant de PostgreSQL) ; la clé des liens visiteurs diffère ; un ancien volume est illisible ou à moitié copié ; l’ancienne base s’est arrêtée **après** la copie, donc a servi de son côté ; la sauvegarde échoue. Il écrit ensuite la liste, le nombre de comptes et de tableaux en service, et attend le mot `EFFACER`. Tout est vérifié de nouveau après la réponse.

Rien ne change dans le produit, l’image, le schéma, ni ce que le bouton publie.

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| Le certificat `monapp-postgres-tls` part seul | Le garder pour le retour | `-Retour` le refait ; une clé qui ne sert plus n’a pas à rester | Retirer `Ancien-Certificat` de `Ranger-Espace` |
| Les volumes restent tant que rien n’est demandé | Les effacer après quelques jours | Ce sont des données ; si la base neuve se perd, ils sont le seul secours | – |
| Accord par le mot `EFFACER` | `OUI` | `OUI` sert déjà à d’autres questions ; ici rien ne se rattrape | `Accorder-Effacement` |
| Une sauvegarde relue avant la question | Seulement les contrôles | Elle prouve que la base en service se relit en entier | Retirer l’appel à `Sauvegarder` |
| Ancienne base qui a servi depuis : refus, et `-Retour` deux fois pour continuer | Une simple phrase d’avertissement | Relevé en relecture : une copie garde l’identité de la base, seules les dates montrent l’écart. Le retour complet met cette base de côté, l’effacement la compte ensuite | Contrôle `$copie` de `Effacer-Espace` |
| Script Linux, même cas : `ANCIENNE_VUE=1` | Deux passages de plus | Un retour abandonné y démarre l’ancienne base sans rien y écrire : le refus serait sans issue | – |
| Le script Linux ne retire rien seul | Le même rangement | Son retour relance l’ancienne installation arrêtée, qui cite ces objets | – |

## Contrôles

- Vrai cluster jetable `kind` d’un nœud, PowerShell 7 sous Linux, images officielles de `4b484701` et `17b1daab`, scripts de ce lot : `reste-ancien-nom.mjs`, à un et à plusieurs pods. Il liste **tous** les objets de l’espace et les disques, et échoue si l’un d’eux garde l’ancien nom sans être prévu. Dixième, onzième, mise à jour, retour, reprise, effacement refusé, accepté, relance : comptes, tableaux, jeton et lien visiteur relus à chaque étape ; aucune coupure pendant l’effacement. À un pod, l’ancienne base marquée comme ayant servi après la copie : refus, puis la suite que dit le script.
- Le même avec `SCRIPT=linux`, pour `passage-ancien-nom.sh`.
- Vrai Docker : `script-windows.mjs … ancien-nom`, pour `canevif.ps1` puis `docker effacer`.
- Imités, joués par la CI sous PowerShell 5.1 et 7 : `tests/kubernetes/windows/script.mjs` (deux essais nouveaux) et `tests/windows/canevif.mjs` (un). Script Linux : `tests/product/former-erase.test.mjs`, nouveau. Ici, PowerShell 7 seulement.
- Trouvé par ces essais : avec Docker, une base sans aucun compte aurait été acceptée. Corrigé.
- Relecture de sécurité indépendante, en lecture seule : aucun point bloquant, trois importants (ancienne base ayant servi depuis, refus sans issue après un retour coupé, menace non décrite) et dix mineurs. Les importants sont corrigés ; les mineurs aussi, sauf le verrou ci-dessous. Pas de seconde relecture. **Une relecture humaine reste à faire avant de publier.**

## Limites

- Jamais essayé : vrai Windows avec Docker Desktop, vrai OpenShift.
- `17b1daab`, publiée, n’a ni le rangement ni l’option : ils arrivent avec la préversion suivante.
- Le script Linux n’a pas de verrou. `revenir`, lancé par une autre personne dans les secondes où l’effacement commence, pourrait le croiser ; il relit l’étape juste avant d’agir.
- L’instant de la copie se lit sur le disque. Si le système de fichiers ne le donne pas, le script affiche la date d’arrêt de l’ancienne base et laisse la personne juger.
- Un dossier `.avant-…` laissé dans un volume `canevif` par un retour n’est pas effacé.
