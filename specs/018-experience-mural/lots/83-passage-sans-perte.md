# Lot 83 · T98 — Un passage qui échoue ne perd rien

**But.** Deux points laissés par la relecture de la onzième préversion ([lot 04](04-preversion.md#onzième-préversion--d26589d4-25-décembre-2026)). Règle : rien ne se perd en silence.

## 1. Une mise à jour Kubernetes qui échoue

**Le défaut est réel.** Il ne concerne que le changement de nom, donc le passage entre la dixième et la onzième, dans les deux sens. Les données y sont copiées dans de nouveaux volumes. Si la nouvelle version servait un instant, puis tombait, le script regardait si un pod était prêt **à ce moment-là**, n’en voyait aucun, et revenait aux anciens volumes.

| Vrai cluster jetable, images officielles | Avant | Après |
|---|---|---|
| `canevif-kubernetes.ps1`, un pod qui sert 45 s puis tombe ; 12 tableaux créés pendant ce temps, tous confirmés | **0 sur 12** dans la version remise ; le script annonçait « sert de nouveau, avec ses données » | 12 sur 12, et le script le dit |
| Base de la version ratée | Laissée en marche | Arrêtée, volume gardé |
| Mise à jour saine ensuite, puis retour | – | 13 tableaux sur 13 à chaque étape |
| `passage-ancien-nom.sh` (Linux, OpenShift), pod prêt sans que le script le voie, un compte créé | **Compte perdu**, sans message | Compte gardé, et le script le dit |

**Un second défaut, trouvé en corrigeant.** La base ratée restait en marche sur le volume où la mise à jour suivante copie : ses fichiers auraient changé sous elle. Elle est maintenant arrêtée après l’échec, et de nouveau avant toute copie.

**La correction.** Chaque écriture de Canevif avance un compteur de la base (`cv_meta`), dans la même transaction. Le script le lit juste avant la copie, puis, après un échec, une fois la nouvelle application arrêtée :

- **même nombre** : personne n’a rien écrit, les volumes d’avant servent tels quels ;
- **nombre différent**, ou premier nombre inconnu : les données d’aujourd’hui reviennent avec l’ancienne version, comme par un retour ordinaire ;
- **base muette** : aucun retour sans accord, car un accès retiré entre-temps marcherait de nouveau. Windows attend quatre minutes, dit « ATTENTION » et le volume où regarder, puis demande de taper OUI ; refuser n’enferme pas, `-Retour` repose la question ; le script Linux s’arrête et dit quelle commande choisir.

Aucun volume n’est effacé. Rien ne change dans le produit, l’image ou le schéma.

**Docker n’est pas touché** : la base n’y est pas copiée.

**Relu puis complété pour la onzième corrigée** ([lot 04](04-preversion.md#onzième-préversion-corrigée--17b1daab-26-décembre-2026)). La première correction laissait encore perdre en silence dans un cas : base muette, `OUI`, et l’ancienne version qui ne démarre pas non plus. Depuis :

- les données d’aujourd’hui restent la référence tant que l’ancienne version ne sert pas vraiment ;
- une base arrêtée net est relancée jusqu’à dix minutes pour se réparer, avant toute question ;
- un retour coupé pendant que l’ancienne version démarre est noté : la commande suivante demande `ANCIENNE` ou `NOUVELLE`, et ne choisit jamais seule ;
- un volume copié à moitié est reconnu et recopié.

## 2. Texte de la couleur du fond, dans un PDF

**Comportement normal, rien n’est corrigé.** Un contenu privé ne peut pas sortir par là :

- une note du mode privé n’est jamais envoyée au navigateur des autres : il n’a rien à écrire dans son PDF ([essai](../../../tests/browser/private-objects.spec.mjs), qui lit tout ce que la page reçoit) ;
- une étape masquée est retirée des objets avant l’export ; seul qui peut déjà la lire peut l’exporter, limite déjà écrite dans le guide ;
- un objet rendu transparent, ou recouvert par un autre, n’est pas écrit ([essai](../../../tests/browser/pdf-text.spec.mjs)).

Reste un texte qu’une personne a écrit elle-même en blanc sur blanc. Tout membre du tableau le lit déjà en le sélectionnant ou en le cherchant. Un traitement de texte fait de même. L’écarter demanderait de comparer chaque lettre à ce qui est peint dessous, et ferait disparaître de vrais textes peu contrastés de la recherche. Le guide prévient déjà.

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| Le compteur de la base décide | Regarder si un pod a été prêt | Un pod effacé, remplacé ou prêt entre deux regards ne laisse pas de trace sûre | Reprendre `Resservir` d’avant |
| Dans le doute, les données reviennent | Demander | Un démarrage écrit déjà un peu : le retour est alors plus long, jamais faux | – |
| Base muette : accord écrit, sinon Canevif reste arrêté | Remettre l’ancienne version seule, comme avant | Relevé en relecture : un membre retiré ou un lien révoqué reviendrait sans que personne l’ait voulu | Retirer la question dans `Resservir` |
| Script Linux, retour automatique : réglages non comparés | Demander un accord | Ceux d’avant servaient quelques minutes plus tôt ; sans terminal, la question bloquerait tout | Retirer `tout_de_suite` |
| Texte invisible d’un PDF : normal | Le retirer | Aucun contenu privé n’y passe | Comparer la couleur au fond dans `src/pdf-text.ts` |
| La onzième proposée n’est pas changée. *Le pilotage en a décidé autrement le 26 décembre : elle est remplacée* | Un nouveau gel | Le propriétaire peut la publier à tout moment ; le défaut demande une panne pendant la mise à jour | Nouvelle préversion depuis cette branche |

## Contrôles

- Reproduit d’abord, sur le cluster imité puis sur un vrai cluster `kind` d’un nœud, images officielles de `4b484701` et `d26589d4`. Mêmes essais après la correction : tableau ci-dessus. Les cas de base muette n’ont été joués que sur le cluster imité à ce moment-là.
- `tests/kubernetes/windows/script.mjs`, joué par la CI sous PowerShell 5.1 et 7 : écritures reprises, aucune seconde copie si personne n’a écrit, base restée en marche arrêtée avant la copie, base muette sans puis avec accord, retour possible après une mise à jour relancée ou une base mal arrêtée. Ici, PowerShell 7 seulement : 10 essais, tous réussis. Durée permise de ce travail portée de 20 à 30 minutes : il en prenait déjà 14.
- `tests/product/former-passage-failure.test.mjs`, nouveau : le script Linux dans les quatre cas, retour manqué compris, cluster imité.
- Passe [`51863740165`](https://github.com/jpfroud/MonApp/actions/runs/51863740165) de `c0e3d603` : entièrement verte.
- Relecture de sécurité indépendante, en lecture seule : deux points bloquants (base muette sans accord, puis impasse après un refus) et cinq importants. Tous corrigés ; les deux derniers détours vers l’impasse sont couverts par un essai, sans nouvelle relecture. Une relecture humaine reste à faire.

## Limites

- Compteur : à un seul pod, si la première écriture d’une transaction groupée est annulée, la suite s’enregistre sans être comptée. Il faudrait que **toutes** les écritures de l’essai soient dans ce cas, connexion comprise, pour que le script se trompe. Lu dans le code (`server/postgres/connection.mjs`), pas reproduit ; à corriger dans le produit.
- Un petit cluster peut manquer de processeur pour les deux bases ensemble pendant le retour du script Linux : l’ancienne attend. Vu avec trois essais à la fois ; `revenir`, relancé, a fini.
- Jamais essayé : vrai Windows avec Docker Desktop, vrai OpenShift.
- La panne à plusieurs pods, la base muette, l’arrêt net et la sauvegarde ratée ont depuis été joués sur un vrai cluster jetable, avec `scripts/agent/preversion-essais/passage-rate.mjs` : résultats dans le [lot 04](04-preversion.md#contrôles-de-17b1daab).
