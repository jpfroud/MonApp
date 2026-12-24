# Lot 69 · Les langues de l’interface

**But.** Lire Canevif dans sa langue, l’anglais d’abord. Tâche T84.

**Demande du propriétaire**, 24 décembre 2026 : « Prévoir un lot pour le multilangue aussi, au moins l’anglais. »

Choix technique : [ADR-0008](../../../docs/adr/0008-langues-de-l-interface.md). Usage : [mode d’emploi](../../../docs/engineering/langues.md). Mots : [glossaire](../../../docs/engineering/glossaire-anglais.md).

## Ce qui est attendu

- Chaque personne choisit sa langue, avant la connexion ou dans ses réglages ; dans une même salle, chacun garde la sienne.
- Le français ne change pas d’un mot. Le contenu des tableaux n’est jamais traduit.
- Une langue inachevée le dit avant et après le choix.
- Un texte nouveau écrit en dur, une traduction manquante ou des trous différents arrêtent la CI.

## Livré

- **Socle** : phrase française comme clé, trous vérifiés à la compilation, pluriels, dates, nombres, tris et `lang` selon la langue. Un seul catalogue chargé ; aucun en français.
- **Choix** sous la connexion et dans Réglages du compte, Profil. Repli de l’exploitation : `MONAPP_DEFAULT_LANGUAGE`.
- **Serveur** : une phrase à trous part avec son modèle et ses valeurs ; `message` reste rempli en français pour une page plus ancienne.
- **Anglais** : connexion, invitation, accueil, réglages personnels, partage, barres et menus du tableau, palettes des post-it, du texte, des formes, des zones, du dessin et des réactions, 180 messages du serveur.
- **D et E** : administration, personnes, journaux, classification, jetons, imports, exports, fichiers et versions. Un journal s’affiche dans la langue de qui le lit, un fichier suit celle de qui l’exporte.
- **Contrôle renforcé** : il voit les phrases françaises sans accent, les compteurs et les morceaux de phrase. 112 textes découverts, ajoutés à la liste d’attente.
- **Contrôle** `pnpm check:texts`, joué par la CI, et liste d’attente qui ne peut que rétrécir.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Retour arrière |
|---|---|---|---|
| Solution maison, phrase française comme clé | i18next, react-intl, Lingui | 1,3 Ko compressé contre 4,5 à 23,8 ; aucune clé à inventer, aucune compilation | Convertir les catalogues, simples paires de phrases |
| Cookie par navigateur | Colonne du compte | Schéma SQLite inchangé ; vaut avant la connexion et sans compte. Ne suit pas la personne d’un appareil à l’autre | Ajouter la colonne avec PostgreSQL |
| Changer de langue recharge la page | Tout redessiner sur place | Aucun texte ne reste dans l’ancienne langue | — |
| Anglais offert « in progress », jamais d’office | Le cacher ; l’afficher d’après le navigateur | La sixième préversion se fige avant la fin : qui le choisit sait ce qui reste en français, et personne ne le reçoit sans l’avoir demandé | Retirer `unfinished` de `language.json` |
| Pages visiteur, participation, aide et tableau intégré entièrement en français | Les ouvrir à moitié traduites | Un visiteur n’a rien choisi : il ne doit pas tomber sur un mélange | Brancher `startLanguage` avec leur tranche |
| Le modèle français identifie un message du serveur | Le `code` d’erreur | Un même code porte plusieurs phrases | — |
| « board » et non « mural » | Le mot de Mural | C’est sa marque | Une ligne par phrase |
| Orthographe américaine, dates de la région du navigateur, `en-GB` à défaut | Un seul anglais | Le jour reste avant le mois pour un public européen | `locale` dans `language.json` |
| Dans la recherche d’actions, l’exemple anglais ne promet pas de quantités | Traduire « Ajouter 10 post-it… » | L’analyse des demandes ne comprend que le français | La tranche « aide et actions » |
| D, E : l’organigramme CSV garde ses en-têtes `PersonID…` dans toutes les langues | Les traduire | Canevif relit ce fichier ; les en-têtes français restent lus | — |
| D, E : une seule liste d’attente refaite, marquée `rules` | Une seconde liste | Une règle plus fine découvre des textes anciens : la liste repart une fois, puis ne peut que rétrécir | Revenir à la marque précédente |
| D : une virgule sans espace dans « possède N espace , à confier » | La laisser | Faute de frappe ; les mots ne changent pas | — |

## Preuves

- `tests/product/langues.test.mjs` : 13 essais sur les phrases, le zéro, les pluriels, le choix, le repli, le serveur et le contrôle.
- `tests/browser/languages.spec.mjs` : 8 scénarios, à 1440 et 390 px, sur Chromium, Firefox et WebKit. Ils cherchent tout mot français visible ou dans un nom accessible, les débordements et les textes coupés.
- 21 parcours touchés, dont celui-ci : 97 scénarios réussis sur chacun des trois moteurs.
- Suite produit entière : 3 588 essais, un échec sans lien (`visitor-presence`, qui cherche « 666 » dans des messages portant des identifiants tirés au hasard ; 5 rejeux réussis). Après la relecture, seuls les essais proches des fichiers corrigés ont été rejoués ici ; la CI rejoue tout.
- Relecture `enterprise-security-reviewer` : aucun point bloquant, quatre importants, tous corrigés.
- Écrans regardés aux deux largeurs : connexion, accueil, réglages, tableau, menus et partage.
- D et E : `languages-administration` et `languages-files`, 7 scénarios à 1440 et 390 px. Le second exporte en anglais un dessin Visio, un PowerPoint modifiable et une copie JSON, puis les rouvre dans un Canevif en français.
- D et E : `tests/product/files-english.test.mjs`, aller-retour de l’organigramme et de Mermaid entre les deux langues. Parcours français voisins : 73 fichiers sur Chromium, une trentaine sur Firefox et WebKit, aucun échec.
- D et E : relecture `enterprise-reviewer`, aucun point bloquant, trois importants ; deux corrigés, le diagnostic de l’IA attend la tranche G. Les écrans ont montré un bouton coupé à 390 px dans l’export : corrigé, et l’essai mesure maintenant les fenêtres.

## Limites

- D et E : le compte rendu d’un import Mural est écrit en français par `server/mural/convert.mjs` ; il attend la tranche G. Le diagnostic de l’IA et les raisons d’un héritier impossible aussi : leurs phrases sont écrites dans `server/`.
- **11 300 textes environ restent en français**, dans 620 fichiers. L’avis de la langue le dit.
- Une langue de repli inconnue de l’installation laisse le français sans prévenir l’exploitation.
- Canevif n’envoie aucun courriel : la tranche « courriels » se réduit au message préparé pour la messagerie de la personne, déjà traduit.
- La traduction n’a pas été relue par une personne anglophone.
- Ce lot n’a pas appelé de skill GStack de revue de plan ; la relecture passe par le profil de revue du dépôt.

## Suite proposée

Chaque tranche possède ses fichiers et son catalogue `src/i18n/en/<tranche>.json`. Une seule touche à `src/App.tsx`.

| Tranche | Fichiers | Textes | Catalogue |
|---|---|---|---|
| A. Tableau : le corps de `src/App.tsx` — **livrée** : aucun texte restant, alignements et « (copie) » compris, parcours `languages-canvas` | `src/App.tsx`, `canvas-texts.ts`, `board-library-results.ts` | 1 240 | `canvas` |
| B. Objets et tableaux à cases — **livrée** : 140 fichiers. Choix faits en autonomie : un tableau à cases propose ses listes dans la langue de ses mots déjà écrits, sinon dans celle de la page ; un objet créé en anglais naît « Area » ou « Card » ; un contexte (`tc`) sépare les mots courts à deux sens. Preuve : `tests/browser/languages-objects.spec.mjs`. | `object-bar`, `table-cells`, `dynamic-table`, `typing`, `links`, `images`, `mind-map-tools`, `board-settings`, `Canvas.tsx`, `Table*`, cartes, documents, graphiques, étiquettes | 0 | `objects` |
| C. Animation, commentaires, présentation — **livrée** : 98 fichiers, aucun texte restant, parcours `languages-workshop` | `facilitation`, `board-panels`, `presentation`, `outline`, activités, ateliers, quiz, appels | 1 320 | `facilitation` |
| D. Administration — **livrée** : 50 fichiers, aucun texte restant, parcours `languages-administration` | `admin`, `application`, `people`, `activity-log`, `Organization*`, classification, jetons | 1 390 | `admin` |
| E. Imports, exports, fichiers, versions — **livrée** : 78 fichiers, aucun texte restant, parcours `languages-files` | `board-export`, `versions`, `files`, `mural-import`, diagrammes, PDF, bureautique | 1 260 | `files` |
| F. Aide, actions, clavier ; icônes, émojis, bibliothèque, modèles | `help`, `actions`, `first-steps`, `keyboard`, `icon-library`, `emoji`, `content-library`, `templates`, `shape-words` | 1 310 | `help` et `library`. Livrée : aucun texte en attente ; une action retenue l’est par sa phrase française ; l’aide nomme les commandes telles qu’affichées, en français là où une autre tranche les attend |
| G. Serveur, visiteurs, IA — **pages livrées** (détail plus bas) ; reste `server/`, 156 fichiers, 1 732 textes | `server`, `visitor`, `ai`, pages intégrées et participation | 2 400 | `server`, `visitor`, `ai` |

**Ordre.** B, C et F d’abord, à trois sessions : c’est ce qu’un atelier voit. Puis A, D et E. G en dernier : `server/` et `ai` bougent encore. A demande une session seule sur `src/App.tsx`, à lancer quand les voisines n’y écrivent plus.

**F demande plus que des traductions** : mots-clés anglais des icônes et émojis, analyse des demandes en anglais, noms des touches (`src/help/key-names.ts`), actions récentes retenues par identifiant.

**Fin.** Liste d’attente vide, `unfinished` retiré, `locale: 'fr-FR'` dans les configurations Playwright, relecture par une personne anglophone.

## Tranche G, première moitié : visiteurs, participation, tableaux intégrés et IA

**Livré.** Les pages et volets de `src/visitor`, `src/ai`, la participation, les tableaux intégrés et les commentaires des visiteurs se lisent en anglais. Un visiteur choisit sa langue sur sa page d’entrée, un participant sous son code ; le lien, le code et le nom saisi survivent au changement. L’avis « in progress » reste. Le jour où `unfinished` part, ces pages suivent le navigateur sans autre travail.

**IA.** Une proposition s’écrit dans la langue des textes choisis ; une création, dans celle de la demande, sinon dans celle de la personne. Les règles de sécurité du lot 68 sont inchangées.

| Décision prise en autonomie | Raison |
|---|---|
| La langue de la personne part dans `Accept-Language` et se réduit à une liste fermée | Le corps des demandes ne change pas ; aucun texte reçu n’atteint la consigne |
| Titres de ton et rubriques du compte rendu dans la langue de la personne | Ce sont des mots de Canevif, pas du modèle |
| « Chat de passage » devient « Visiting cat » à la lecture, dans la page | Le serveur écrit un nom pour toute la salle ; chacun lit le sien. Un nom saisi ne change jamais |
| Le lien ou le code revient dans l’adresse le temps du rechargement | Rien n’est gardé dans le navigateur ; la page le retire aussitôt |
| `markedName` importé d’un nouveau fichier par `Canvas.tsx` et `draw-typing-mark.ts` (tranche B) | Une ligne chacun, pour que le nom suive la langue sur la toile |

**Preuves.**

- `tests/browser/languages-visitors.spec.mjs` : 8 scénarios (entrée, tableau, menus, personnes, commentaires, participation, tableau intégré, IA), à 1440 et 390 px, sur les trois moteurs. Il cherche tout mot français visible ou dans un nom accessible, les débordements et les textes coupés. Écrans regardés aux deux largeurs.
- `tests/product/langues-visiteurs.test.mjs` : 4 essais sur les 36 noms, les noms saisis, la liste fermée des langues et la consigne de l’IA.
- 26 parcours touchés, 194 scénarios réussis sur chacun des trois moteurs, dont ceux rejoués après correction. Un essai de `version-embed` échouait parfois sous WebKit chargé, avec ou sans cette tranche : WebKit coupe la réponse d’un cadre interdit avant sa fin. L’essai la compte maintenant à sa fermeture.
- Suite produit après fusion : 3 578 réussis, 67 ignorés, aucun échec. Une course entre deux connexions dans l’essai d’arrêt de `board-ai.test.mjs` est corrigée.
- Relecture `enterprise-security-reviewer` : rien de bloquant ni d’important, trois mineurs. Deux corrigés (lien perdu si la langue change pendant la vérification du compte ; cadre sans cookies essayé), un noté plus bas.

**Limites.**

- Si le rechargement échoue, réseau coupé, le lien ou le code reste dans la barre d’adresse. Relevé mineur de la relecture ; `history.state` l’éviterait.
- Un tableau intégré sur un autre site ne reçoit pas le choix gardé par Canevif : français jusqu’à l’ouverture de l’anglais par le navigateur.
- À 1440 px, « Plus d’outils » s’ouvre vide pour un visiteur. Le contenu vient de `src/App.tsx`, hors de cette tranche.
- L’effet des consignes de langue sur un vrai modèle n’est pas mesuré : les essais lisent la consigne envoyée. Traduction non relue par une personne anglophone.

**Seconde moitié : `server/`.** 156 fichiers, 1 732 textes. Les plus gros : `store` 322, `validation` 188, `index` 98, `live` 69, `visitor-note-operations` 41, `presentation-quiz` 36, `activities` 30, `board-rich-text` 27, `shared-presentation` 26, `visitor-links` 24, `board-templates` 23, `voting` 22. La liste complète est dans `src/i18n/pending.json`. S’y ajoutent les textes que le serveur écrit dans le tableau ou montre à tous, que le contrôle ne suffit pas à traiter :

- « Groupe 1 » (`store.mjs`, tri par couleur) ;
- « Auteur 1 » et « Attribution indisponible » (`note-author-cluster-layout.mjs`) ;
- « Visiteur 1a2b… » (`note-last-editor.mjs`, `visitor-comments.mjs`) : déjà relu en anglais dans les commentaires, pas dans la dernière modification d’un objet ;
- « … de passage » (`visitor-identity.mjs`) : traduit dans la page, à garder en français côté serveur.
