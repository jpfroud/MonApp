# Lot 32 · Fenêtre Actions

**But.** Taper une demande courante et la voir faite, comme avec l’éclair de Mural. Lignes « 32 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). En parallèle de tous les lots, sauf le 35, qui refait la même fenêtre `CommandDialog` pour l’export. Commentaires en nombre : après le lot 08. Bibliothèque (19), guide et documentation (28) : une entrée chacun, quand ils existent.

**Zone de l’interface.** Éclair et Ctrl+/. **Ce qui se voit le plus** : « ajouter 10 post-it » ne trouve rien.

**Référence publique.** [Actions](https://support.mural.co/s/article/Actions) : on tape une commande, avec des propositions pendant la frappe, ou on filtre par catégorie ; créer jusqu’à cent objets, ranger, animer, ouvrir un panneau, apprendre.

1. **Créer** : « ajouter N » post-it, titres, textes, zones, formes, connecteurs ou commentaires, de 1 à 100, en grille au milieu de la vue, sélectionnés, une seule annulation.
2. **Ranger** la sélection : en ligne, en colonne, en grille, par type ; aligner sur six côtés ; répartir en largeur ou en hauteur ; verrouiller ou déverrouiller la sélection, tout, ou tous les post-it.
3. **Animer**, pour qui en a le droit : minuteur de N minutes, pause, arrêt ; mode privé ; vote et résultats ; rassembler ; laser ; confettis (lot 09).
4. **Ouvrir** : chaque panneau de la barre de gauche, import, recherche, mini-carte, réglages de navigation, raccourcis, aide.
5. **Comprendre** : ordre des mots libre, accents et pluriels ignorés, synonymes courants (note, post-it ; minuteur, chrono), nombres en chiffres ou en lettres, meilleur résultat en premier. Une commande qui demande une sélection le dit, au lieu de disparaître.
6. **Filtrer** : boutons Fréquentes, Créer, Ranger, Animer, Ouvrir, Apprendre ; « Fréquentes » reprend les dernières commandes de la personne.

**Dans le code.** `CommandDialog` (`src/App.tsx`, 18 958) et la liste passée à la fenêtre (17 431). Sortir la fenêtre et l’analyse de la demande dans `src/actions/`, sans toucher aux commandes ; l’analyse est une fonction pure, testée sans navigateur. Créer en nombre : voie de la fenêtre « Ajouter des notes en série ». Verrouiller : `changeBoardLocks`. Dernières commandes gardées dans le navigateur, par compte. Ni serveur, ni données.

**Décisions prises en autonomie.**
- Règles et synonymes écrits à la main. Écarté : une IA. Mural ne la réserve qu’à générer, résumer et regrouper par sujet.
- Garder les commandes propres à Canevif (Kanban, chronologie, jetons), après les autres. Écarté : les retirer.
- Un septième bouton, « Exporter » : ces commandes existaient dans la fenêtre et n’entraient dans aucune des six catégories. Écarté : les ranger dans « Ouvrir ». Retour : `actionCategories`.
- Sans nombre, la fenêtre propose 10 post-it ou 5 autres objets. Un nombre hors de 1 à 100 est refusé avec la raison. Écarté : ramener 101 à 100 sans le dire.
- Un seul commentaire à la fois : il n’existe qu’avec son texte. Écarté : créer des commentaires vides.
- Un minuteur déjà lancé n’est pas remplacé : la commande demande de l’arrêter d’abord. Écarté : écraser celui que tout le monde suit.
- « Verrouiller un post-it », au singulier, vise la sélection ; « tous les post-it » et « Tout verrouiller » sont réservés à qui anime ; « Tout déverrouiller » est ouvert à tout éditeur, comme dans le menu du lot 40. Le verrou posé peut être retiré par tout membre ; « Seulement les animateurs » reste dans « Verrouiller des objets ».
- Champ vide, Entrée ne lance rien tant qu’aucune ligne n’est choisie : sinon Ctrl+/ puis Entrée referait la dernière commande.
- Français d’abord, quelques mots anglais acceptés (« sticky », « timer »). Écarté : français seul.

**Vérifier.** Une centaine de demandes écrites dans un test : bonne commande, bon nombre, aucune fausse correspondance ; 0, 101, « mille », nombre négatif. Un lecteur ne voit pas ce qu’il ne peut pas faire, un participant n’a pas les commandes d’animation, les outils masqués sont absents. Cent post-it en une annulation, hors ligne puis reconnecté, tableau proche de sa limite. Clavier seul, 390 px. Relecture par `enterprise-reviewer`.

**Résultat.** Rien n’était fait avant ce lot : la fenêtre ne cherchait qu’un texte exact.

- **Fait.** Les six points, dans `src/actions/` : `understand.ts` (analyse, fonction pure), `board-actions.ts` (création en nombre, verrous, minuteur), `create-many.ts` (grille), `timer-command.ts`, `recent-actions.ts`, `ActionsDialog.tsx`. Création, rangement et verrous passent par la file du lot 24.
- **Trouvé en rejouant avec 250 ms, ou sous WebKit.** Trois commandes enchaînées étaient refusées à tort : « Verrouiller la sélection » juste après une création, « Tout déverrouiller » juste après un verrou, « Ranger » avant que l’écran montre les objets créés. Corrigées et couvertes par le même parcours.
- **Relecture** par `enterprise-reviewer` : aucun bloquant, cinq importants et quatre mineurs, tous corrigés. Aucune commande de l’ancienne liste n’a disparu (libellés comparés).
- **Contrôles.** Types et construction. Parcours de la fenêtre et des verrous, sur la version poussée : 15 réussis sous chacun des trois moteurs, et 9 avec `SLOW=250` sous Chromium. Avant la dernière fusion, seize fichiers voisins sous Chromium : 123 réussis. Suite produit : 2 817 réussis, 64 ignorés, aucun échec, jouée avant la reprise du mode privé ci-dessous et la dernière fusion, donc laissée à la CI pour la version poussée. Écrans regardés à 1440 et 390 px.
- **Mode privé.** Les outils et créations proposés suivent la règle du lot 30 : post-it, textes, formes et traits. Cette reprise est venue après la relecture ; elle passe par la garde existante d’`enqueueOperations` et n’a pas eu de relecture de sécurité séparée.

**Limites.**
- « Mode privé », « Lancer un vote » et les groupes d’atelier ouvrent leur réglage ; ils ne se lancent pas en une phrase.
- « Regrouper par couleur, étiquette, auteur ou mots-clés » reste dans la barre d’objet.
- Le minuteur montre son état tel que reçu : « pause » demandé dans l’instant qui suit le lancement peut répondre « Aucun minuteur en cours. »
- Dans la zone d’un groupe d’atelier trop petite, la création est refusée, sans réduire les post-it comme le fait « Ajouter des notes en série ».
- Cent post-it s’ajoutent à un tableau de 9 960 objets (essai unique, non conservé) ; le serveur n’a pas opposé de limite de nombre à cette écriture.
- Une faute de frappe n’est pas rattrapée.
- Deux créations de suite sans bouger la vue se posent l’une sur l’autre, au centre.

## Seconde tranche : le clic perdu

**Cause.** `usePressAction` gardait la commande telle qu’elle était à l’appui. Un enregistrement confirmé avant le relâchement la laissait croire à une écriture encore en route : elle ne faisait rien, sans le dire. Sur la barre d’objet, 17 commandes sur 178 essayées perdaient ainsi le clic ; après correction, aucune sur les 95 rejouées.

**Correction commune.** Au relâchement, la commande du dernier rendu part si la sélection est la même, si le bouton annonce la même chose et si personne d’autre, ni un autre onglet, n’a touché ces objets. Sinon celle de l’appui garde ses contrôles, et un abandon se dit avec son motif.

**Annuler une suppression** (`object-destination:145`) rend aussi ce qui a changé ailleurs avant qu’elle n’arrive : pendant l’attente, après une coupure, ou quand mon propre texte est refusé.

**Quatre essais irréguliers.**

| Essai | Verdict |
|---|---|
| `visitor-tools:204` | Défaut du produit : « Rétablir » était offert avant que l’écran montre les objets rendus. Corrigé. Un appui refusé au-delà d’une seconde est désormais annoncé. |
| `visitor-tools:759` | Défaut du produit : un champ ouvert avant de savoir que le texte porte un lien restait ouvert. Il se referme s’il est intact. |
| `replication-exports:43` | Défaut de l’essai : il lisait le tableau avant l’ajustement de la hauteur d’un texte. Il attend maintenant cet enregistrement. |
| `canvas-context-menu:138` | Cause non établie : 88 passages réussis sous WebKit, dont 64 avec six navigateurs à la fois et 40 avec 250 ms. |

**Décisions prises en autonomie.**
- Repartir du dernier rendu, sous condition. Écarté : toujours, ce qui écraserait le changement d’autrui ; ou bouton par bouton.
- L’annulation reprend les champs changés ailleurs dans l’état confirmé juste avant la suppression. Écarté : recopier l’objet entier, ce qui casserait l’annulation d’un lot dont le serveur a vidé les liens.

**Contrôles.** Types et construction. `slow-results`, `object-destination`, `replication-exports`, `visitor-tools`, `tag-colors` : 60 réussis sous Chromium et Firefox ; sous WebKit 59, puis le soixantième après correction de sa coupure simulée (6 passages). Dix-neuf fichiers voisins sous Chromium : 229 réussis. Les essais d’annulation échouent sans la correction. Relecture `enterprise-reviewer` : aucun bloquant, quatre importants et un mineur, corrigés ; ces corrections n’ont pas été relues à leur tour. Suite produit : 2 867 réussis, 64 ignorés, et deux échecs par délai dépassé pendant les autres suites (`activity-audience-runtime`, `board-call-signal-runtime`) ; ces deux fichiers rejoués seuls : 26 réussis. Après la dernière fusion : construction, les cinq fichiers sous Chromium (60 réussis) et `slow-results` sous Firefox et WebKit (20 réussis chacun) ; le reste revient à la CI. Écrans regardés à 1440 et 390 px.

**Limites.**
- Si la suppression a atteint le serveur et que la coupure emporte sa réponse, la page ne peut plus apprendre le changement d’autrui : l’annulation rend l’objet tel que la personne le voyait.
- `replication-exports:43` échoue sous Chromium avec 300 ms de retard (menu des options refermé, ligne 112), déjà avant cette tranche.
