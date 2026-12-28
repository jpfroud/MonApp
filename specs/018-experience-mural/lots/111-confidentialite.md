# Lot 111 · T140 — Ce qui se voit, ce qui se garde, ce qui se reçoit

**But.** Version 1.0.5 : un contenu masqué ou réservé ne sort pas par un chemin détourné ; le journal garde ce qui compte ; un fichier reçu est jugé sur ce qu’il contient. Aucun changement de schéma, aucune option allumée.

**État.** Première tranche faite et relue, en local. Voir « Reste ».

## Fait

| Sujet | Règle retenue | Essais |
|---|---|---|
| Étape masquée | Elle l’est aussi dans les copies liées d’un autre tableau, grille comprise, et dans la boîte de réception. La recherche ne la trouve que pour qui peut la montrer | `covered-elsewhere` |
| Exports CSV | Une seule fonction, `server/csv-text.mjs`, pour les objets, les votes, les personnes et le journal. Chaque morceau qu’un tableur pourrait isoler est protégé ; Canevif relit son propre fichier à l’identique | `csv-text`, `table-csv` |
| « Tout le tableau » | PNG, SVG, PDF et PowerPoint s’arrêtent aux limites du canevas, sauf si la personne les a levées | `hidden-content-exports` |
| Objet transparent | Rien à lire dans le SVG | `board-svg` |
| Résultats de vote | L’export suit la classification, comme les autres ; la lecture reste | `hidden-content-exports` |
| Images AVIF | Jugées sur la taille du flux lui-même ; refusées si elle ne se lit pas (`server/avif-size.mjs`) | `avif-size` |
| Couleurs, adresses | Une couleur n’est jamais une adresse. Une adresse trop longue répond 404 | `strict-transport` |
| Votes par lien | Un bulletin vide ne prend pas de place ; 2 000 membres et 2 000 visiteurs, comptés à part | `voting-visitors` |
| Activités | 4 000 places et 64 codes au plus par propriétaire, sur 20 000 et 512 ; réglable | `activity-audience-runtime` |
| Journal | Accès donnés et transmissions ont leur propre réserve. Mille accès donnés par personne et par jour, réglable ; un retrait ne se refuse jamais | `organization-audit` |
| Transmission | Refusée vers un compte suspendu | `application-administration` |
| Restriction de copie | Une analyse automatique ne la lève plus, sur toute installation | `board-classification-store` |
| En-têtes | Liaisons en direct limitées à l’adresse de la page ; `Strict-Transport-Security` | `strict-transport` |
| Relais d’appels | Un seul nom par personne, pour que les quotas du relais s’appliquent | `board-calls` |

## Décisions prises en autonomie

- **Copies liées et boîte de réception : masqué pour tous**, animateurs compris. Un rideau est commun à tout le tableau. Autre option : le montrer à qui peut l’ouvrir. Retour : `curtains`, dans `server/store.mjs`.
- **« Tout le tableau » coupé aux limites**, plutôt qu’un simple avertissement. JSON et CSV gardent tout ; les exports par zone gardent chaque zone.
- **Apostrophe visible dans un CSV** après une virgule suivie d’un signe, par exemple « Bonjour, @Marie ». Les listes « - lait » n’en prennent pas.
- **Mille accès par jour** : de quoi ranger 200 personnes dans cinq salons. Un groupe compte pour un accès ; l’annuaire et les imports Mural, pour aucun. Réglage : `CANEVIF_ACCESS_GRANTS_PER_DAY`.
- **Quatre mille places par propriétaire** : deux salles de 2 000 personnes à la fois. Réglage : `CANEVIF_ACTIVITY_SEATS_PER_OWNER`.
- **30 jours pour `Strict-Transport-Security`**, sans les sous-domaines, et jamais pour `localhost`, une adresse IP ou un nom de réseau local. `CANEVIF_HSTS_SECONDS=0` fait oublier la règle.
- **Attente changée dans `table-csv`** : une seconde apostrophe après une tabulation.
- **« - mot » reste sans apostrophe dans un CSV** au milieu d’une cellule, si la ligne n’a ni parenthèse, ni référence de cellule.
- **Hausse automatique vers un niveau qui permet la copie** : le niveau s’affiche, la restriction du précédent reste dessous.
- **Images AVIF dont le flux redimensionne ses images** : refusées. Aucun des quatre encodeurs essayés n’en écrit.

## Relectures de sécurité

Deux relectures indépendantes, en lecture seule. La première : un point bloquant et quatre importants. La seconde, sur les corrections : un bloquant et un important, tous deux corrigés, puis rejoués par des essais. Une troisième, sur les corrections suivantes : aucun bloquant, un important et trois mineurs, corrigés.

## Au propriétaire

Cinq choix, transmis au pilotage par message. Rien n’est construit pour eux.

## Reste

- **Pas commencés** : F12, F13, F17, F22, F34 (demande un accord sur le schéma), F40, F41, F57, F58.
- **À compléter** : exports par zone et limites du canevas ; recherche au-delà de 300 résultats.
- **Non essayé** : Excel et LibreOffice ; les images refusées dans un vrai navigateur ; les en-têtes derrière un vrai relais.

## Preuve par l’échec

Chaque correction a été retirée seule, puis son essai rejoué : F2, F11, F16, F19 (réserve), F23, F24, F25, F30, F31, F37, F38, F47, F48, G2, G31, G49, E31 et E33 échouent sans elle. F42 partage la règle et l’essai de F16.

## Contrôles, 28 décembre 2026

- `hidden-content-exports`, `voting`, `export-window` sous Chromium, Firefox et WebKit : 28 réussis par moteur.
- Suite produit entière avant la dernière fusion : 4 126 essais, 58 ignorés, cinq écarts attendus, trois échecs d’épreuves à plusieurs pods sous charge, qui passent jouées seules. Après fusion : 22 fichiers touchés rejoués.
- `pnpm check`, `pnpm build`, `pnpm check:texts`, détection de secrets.
