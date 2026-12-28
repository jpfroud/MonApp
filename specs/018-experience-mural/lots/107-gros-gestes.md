# Lot 107 · T130 — Attente du serveur pendant les gros gestes

**But.** Version 1.0.4. Un geste qui touche des centaines d’objets ne fait plus attendre les autres personnes : aucun arrêt du fil principal au-delà de 200 ms, et `/api/health` répond pendant le geste.

**État.** Points 1 à 5 faits. Point 6 à reprendre, voir « Reste ». Livré après le lot 106.

## Fait

| Geste | Changement |
|---|---|
| Tout révéler, révéler les siens | Parts de 25 objets au plus, chacune dans un poste, à sa place derrière les gestes reçus. Aucune recherche d’ancien contenu pour un objet neuf ; index de recherche écrit par part. Les auteurs relisent leur manche deux fois par seconde au plus |
| Rouvrir un tableau archivé | Dans un poste ; index refait par lots |
| Poser un contenu, annuler sa pose | Dans un poste ; la pose, les objets et leurs accompagnements se relisent en quelques demandes |
| Aperçu « tout déverrouiller » | Lecture dans un poste ; groupes, copies liées et derniers verrous en une demande chacun |
| Copies liées et liens de cellule | Lecture dans un poste, contenus par paquets de 200. Pour un lien, la copie puis l’empreinte se vérifient avant tout contenu. L’accès aux tableaux d’origine se relit juste avant l’envoi |

L’ordre « tout ce qui est reçu est écrit avant un changement de droit » ne change pas : `settle` et `board-desks.mjs` sont intacts. Aucun changement de schéma.

## Mesures

Même machine, quatre cœurs, PostgreSQL local, sonde de `/api/health` toutes les 5 ms. Attente la plus longue de la sonde :

| Geste | Avant | Après |
|---|---|---|
| Révéler 300 post-it | 901 ms | 2 ms |
| Révéler 1 000 post-it | 4 211 ms | 103 ms |
| Rouvrir 5 000 objets | 6 198 ms | 1 ms |
| Annuler la pose de 180 objets | 897 ms | 4 ms |
| Aperçu des verrous, 9 000 post-it, 100 groupes | 9 311 ms | 3 ms |
| Lire 8 copies de 590 objets | 763 ms | 6 ms |
| Lien de cellule, copie inconnue | 4 379 ms | 1 ms (réponse en 13 ms) |
| Lien de cellule, empreinte dépassée | 4 181 ms | 1 ms (réponse en 15 ms) |

Le temps par post-it révélé croît peu : environ 4 ms, à 300 comme à 1 000. Une révélation complète dure un peu plus longtemps qu’avant (1 000 : 4,0 à 4,6 s au lieu de 4,2 s), les parts laissant passer le reste.

## Contrôles

- Nouveau `tests/postgres/service/long-gestures.test.mjs`, six essais : le geste est retenu dans la base, le service doit répondre. Sur l’ancien serveur, le fichier échoue ; sans la relecture de l’accès à l’origine, son essai échoue.
- Après fusion de la branche : 240 essais des domaines touchés, 237 réussis, 2 ignorés, 1 échec. Cet échec venait de l’essai nouveau, qui voyait les verrous d’une autre base ; corrigé, puis rejoué cinq fois avec succès.
- Avec les postes, essais du produit (`served.sh`) : 31 réussis. Types : bons. Secrets : aucun.
- Relecture `enterprise-security-reviewer` : aucun bloquant ni important, quatre mineurs laissés, ci-dessous.
- Après fusion avec le lot 106 : suite Product entière, 4 041 essais, 3 978 réussis, 58 ignorés, 5 échecs tous classés « écarts attendus » du pont d’essai. `pod-trials` réussi, l’attente vue au lot 106 n’est pas revenue.
- Parcours mode privé, verrous, bibliothèque et copies liées : 21 fichiers, 199 réussis sous Chromium, Firefox et WebKit, aucun échec.
- La branche a encore avancé ensuite (lots 102 à 105) : contrôle court des domaines touchés seulement ; le reste revient à la CI.

## Décisions prises en autonomie

- **Poste et parts ensemble**, plutôt que l’un ou l’autre : un poste libère le fil principal, des parts courtes libèrent les écritures qui attendent la fin des travaux. Retour en arrière : `revealPartNotes`.
- **Accès à l’origine d’une copie perdu pendant la lecture** : réponse 503 à redemander, plutôt qu’une réponse partielle.
- **Poser** suit le même chemin qu’annuler, sans que la fiche le demande : c’est la même commande.

## Reste

- **Point 6, non commencé** : importer, dupliquer, rouvrir une version, import Mural.
- Réouverture d’un grand tableau (0,7 s) et pose ou annulation (0,5 à 0,7 s) forment chacune une seule écriture. Une écriture du fil principal arrivée au même instant attend sa fin : le but de 200 ms n’est donc pas tenu dans ce cas.
- Mesures faites sur un seul pod.

Mineurs de la relecture, laissés :

- une restriction de copie posée sur l’origine pendant une lecture ne vaut qu’à la lecture suivante, avec un seul pod ; la personne lit encore l’origine ;
- le volume relu par une annulation envoyée avant la fin de sa pose n’est pas compté ;
- à plusieurs pods, une réouverture n’attend plus que les autres confirment les retraits ; le tableau était déjà inaccessible ;
- une pose qui attendrait plus de quinze secondes pourrait perdre sa réponse ; renvoyée, elle ne se double pas.
