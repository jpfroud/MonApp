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
- **Choix** sous la connexion et dans Réglages du compte, Profil. Repli de l’exploitation : `CANEVIF_DEFAULT_LANGUAGE`.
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
| Anglais offert « in progress » jusqu’à la fin de la tranche G, puis ouvert d’après le navigateur | Le cacher ; l’ouvrir à moitié traduit | Qui le choisissait savait ce qui restait en français | Remettre `unfinished` dans `language.json` |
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

- Une langue de repli inconnue de l’installation laisse le français sans prévenir l’exploitation.
- Canevif n’envoie aucun courriel : la tranche « courriels » se réduit au message préparé pour la messagerie de la personne, déjà traduit.
- La traduction n’a pas été relue par une personne anglophone.
- Ce lot n’a pas appelé de skill GStack de revue de plan ; la relecture passe par le profil de revue du dépôt.

## Tranches

Chaque tranche possède ses fichiers et son catalogue `src/i18n/en/<tranche>.json`. Une seule touche à `src/App.tsx`.

| Tranche | Fichiers | Textes | Catalogue |
|---|---|---|---|
| A. Tableau : le corps de `src/App.tsx` — **livrée** : aucun texte restant, alignements et « (copie) » compris, parcours `languages-canvas` | `src/App.tsx`, `canvas-texts.ts`, `board-library-results.ts` | 1 240 | `canvas` |
| B. Objets et tableaux à cases — **livrée** : 140 fichiers. Choix faits en autonomie : un tableau à cases propose ses listes dans la langue de ses mots déjà écrits, sinon dans celle de la page ; un objet créé en anglais naît « Area » ou « Card » ; un contexte (`tc`) sépare les mots courts à deux sens. Preuve : `tests/browser/languages-objects.spec.mjs`. | `object-bar`, `table-cells`, `dynamic-table`, `typing`, `links`, `images`, `mind-map-tools`, `board-settings`, `Canvas.tsx`, `Table*`, cartes, documents, graphiques, étiquettes | 0 | `objects` |
| C. Animation, commentaires, présentation — **livrée** : 98 fichiers, aucun texte restant, parcours `languages-workshop` | `facilitation`, `board-panels`, `presentation`, `outline`, activités, ateliers, quiz, appels | 1 320 | `facilitation` |
| D. Administration — **livrée** : 50 fichiers, aucun texte restant, parcours `languages-administration` | `admin`, `application`, `people`, `activity-log`, `Organization*`, classification, jetons | 1 390 | `admin` |
| E. Imports, exports, fichiers, versions — **livrée** : 78 fichiers, aucun texte restant, parcours `languages-files` | `board-export`, `versions`, `files`, `mural-import`, diagrammes, PDF, bureautique | 1 260 | `files` |
| F. Aide, actions, clavier ; icônes, émojis, bibliothèque, modèles | `help`, `actions`, `first-steps`, `keyboard`, `icon-library`, `emoji`, `content-library`, `templates`, `shape-words` | 1 310 | `help` et `library`. Livrée : aucun texte en attente ; une action retenue l’est par sa phrase française ; l’aide nomme les commandes telles qu’affichées, en français là où une autre tranche les attend |
| G. Serveur, visiteurs, IA — **livrée** (détail plus bas) | `server`, `visitor`, `ai`, pages intégrées et participation | 2 400 | `server`, `visitor`, `ai` |

**Ordre.** B, C et F d’abord, à trois sessions : c’est ce qu’un atelier voit. Puis A, D et E. G en dernier : `server/` et `ai` bougent encore. A demande une session seule sur `src/App.tsx`, à lancer quand les voisines n’y écrivent plus.

**F demande plus que des traductions** : mots-clés anglais des icônes et émojis, analyse des demandes en anglais, noms des touches (`src/help/key-names.ts`), actions récentes retenues par identifiant.

**Reste.** Une relecture par une personne anglophone.

## Tranche G, première moitié : visiteurs, participation, tableaux intégrés et IA

**Livré.** Les pages et volets de `src/visitor`, `src/ai`, la participation, les tableaux intégrés et les commentaires des visiteurs se lisent en anglais. Un visiteur choisit sa langue sur sa page d’entrée, un participant sous son code ; le lien, le code et le nom saisi survivent au changement.

**IA.** Une proposition s’écrit dans la langue des textes choisis ; une création, dans celle de la demande, sinon dans celle de la personne. Les règles de sécurité du lot 68 sont inchangées.

| Décision prise en autonomie | Raison |
|---|---|
| La langue de la personne part dans `Accept-Language` et se réduit à une liste fermée | Le corps des demandes ne change pas ; aucun texte reçu n’atteint la consigne |
| Titres de ton et rubriques du compte rendu dans la langue de la personne | Ce sont des mots de Canevif, pas du modèle |
| « Chat de passage » devient « Visiting cat » à la lecture, dans la page | Le serveur écrit un nom pour toute la salle ; chacun lit le sien. Un nom saisi ne change jamais |
| Le lien ou le code attend le rechargement dans l’état de l’historique de l’onglet, jamais dans l’adresse | Un rechargement manqué ne le montre pas ; la page l’efface en le lisant. Si elle ne revient jamais, il reste dans cet onglet jusqu’à sa fermeture |
| `markedName` importé d’un nouveau fichier par `Canvas.tsx` et `draw-typing-mark.ts` (tranche B) | Une ligne chacun, pour que le nom suive la langue sur la toile |

**Preuves.**

- `tests/browser/languages-visitors.spec.mjs` : 8 scénarios (entrée, tableau, menus, personnes, commentaires, participation, tableau intégré, IA), à 1440 et 390 px, sur les trois moteurs. Il cherche tout mot français visible ou dans un nom accessible, les débordements et les textes coupés. Écrans regardés aux deux largeurs.
- `tests/product/langues-visiteurs.test.mjs` : 4 essais sur les 36 noms, les noms saisis, la liste fermée des langues et la consigne de l’IA.
- 26 parcours touchés, 194 scénarios réussis sur chacun des trois moteurs, dont ceux rejoués après correction. Un essai de `version-embed` échouait parfois sous WebKit chargé, avec ou sans cette tranche : WebKit coupe la réponse d’un cadre interdit avant sa fin. L’essai la compte maintenant à sa fermeture.
- Suite produit après fusion : 3 578 réussis, 67 ignorés, aucun échec. Une course entre deux connexions dans l’essai d’arrêt de `board-ai.test.mjs` est corrigée.
- Relecture `enterprise-security-reviewer` : rien de bloquant ni d’important, trois mineurs. Deux corrigés (lien perdu si la langue change pendant la vérification du compte ; cadre sans cookies essayé), un noté plus bas.

**Limites.**

- Un tableau intégré sur un autre site ne reçoit pas le choix gardé par Canevif : il suit le navigateur.
- L’effet des consignes de langue sur un vrai modèle n’est pas mesuré : les essais lisent la consigne envoyée. Traduction non relue par une personne anglophone.

## Tranche G, seconde moitié : le serveur, puis l’ouverture de l’anglais

**Livré.** Tout ce que `server/` montre à une personne se lit en anglais : refus, réglages, compte rendu d’import Mural, diagnostic de l’IA, raisons d’un héritier impossible, noms posés sur un tableau. La liste d’attente est vide. L’avis « in progress » a disparu et Canevif s’ouvre en anglais quand le navigateur est en anglais, pour les visiteurs, les participants et les tableaux intégrés aussi. Le choix fait à la main passe avant le navigateur.

**Ce que le contrôle ne voyait pas**, trouvé et traduit : les refus de l’IA, « -modifiable.pptx », les colonnes du planificateur, les en-têtes du CSV d’un graphique, « Étape masquée » chez un invité, « Visiteur 1A2B… » dans l’activité. Le contrôle lit désormais les refus qui passent par une fonction.

| Décision prise en autonomie | Raison |
|---|---|
| `message` reste rempli en français, la phrase et ses trous partent à côté | Un ancien client comprend encore le serveur |
| La page envoie sa langue dans `X-Canevif-Language` quand le serveur écrit des mots sur le tableau : « Groupe 1 », « Copie liée », « Réponses » | Ces mots deviennent du contenu : ils naissent dans la langue de qui agit, puis ne changent plus. Une langue inconnue donne le français |
| « Objet sans texte », « Invité … », « Visiteur … » et « Étape masquée » se traduisent à l’affichage | Le serveur les écrit pour toute la salle ; chacun lit le sien |
| Restent en français : SCIM, commandes d’exploitation, erreurs de démarrage, journal du serveur, erreurs internes, relais d’appel, consignes envoyées au modèle d’IA | Personne ne les lit dans l’interface |
| Les parcours et les outils de mesure fixent leur navigateur en `fr-FR` | Playwright se présente en `en-US` et ouvrirait l’anglais |

**Preuves.**

- `tests/product/langues-serveur.test.mjs` : 8 essais sur les phrases à trous, les mots écrits sur un tableau, l’ancien client et la langue de chaque demande dans un autre fil d’exécution.
- `tests/browser/languages-tour.spec.mjs` : un navigateur anglais, sans rien choisir, crée un compte et un tableau, pose des post-it, vote, exporte, puis entre en visiteur ; à 1440 et 390 px. `languages.spec.mjs` vérifie `en-US`, `en-IE`, `fr-CA` et `de-DE`.
- Administration et IA contre le faux modèle : `languages-administration` et `languages-visitors`. Écrans regardés aux deux largeurs.
- Suite produit : 3 591 réussis, 67 ignorés, aucun échec. Les corrections venues ensuite de la relecture ont rejoué leurs sept fichiers.
- Parcours : 11 fichiers, 92 scénarios réussis sur Chromium et autant sur Firefox ; sur WebKit, les mêmes fichiers réussis, sept rejoués après une interruption due à deux séries lancées ensemble. 8 parcours voisins (barres, appels, import Mural, planificateur, copies liées, étapes de connecteur, IA, rideaux des visiteurs) : 46 réussis et 2 ignorés sur Firefox comme sur WebKit. Avant les corrections des relectures, 28 fichiers et 170 scénarios réussis sur Chromium.
- Relecture de l’anglais par un agent au contexte neuf : 79 défauts, tous corrigés (contresens, « workspace », « table », unités). Il a lu en entier `server`, `ai`, `common`, `home`, `visitor` et `library`, et échantillonné les autres catalogues.
- Relecture `enterprise-security-reviewer` : rien de bloquant, deux importants et cinq mineurs. Six corrigés, un noté dans les limites.

**Limites.**

- Un post-it dont le texte est exactement « Objet sans texte » se lit traduit dans des résultats de vote.
- La petite image d’un tableau à l’accueil garde « Étape masquée » en français.
- L’anglais a été relu par un agent au contexte neuf, pas par une personne anglophone.
- L’effet des consignes de langue sur un vrai modèle d’IA n’est pas mesuré.
