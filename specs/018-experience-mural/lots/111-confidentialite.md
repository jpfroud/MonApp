# Lot 111 · T140 — Ce qui se voit, ce qui se garde, ce qui se reçoit

**But.** Version 1.0.5 : un contenu masqué ou réservé ne sort pas par un chemin détourné ; le journal garde ce qui compte ; un fichier reçu est jugé sur ce qu’il contient. Aucun changement de schéma, aucune option allumée.

**État.** Première tranche faite, en local. La liste « Reste » n’est pas commencée.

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
| Votes par lien | Un bulletin vide ne prend pas de place ; 1 500 visiteurs au plus sur 2 000 votants | `voting-visitors` |
| Activités | 4 000 places et 64 codes au plus par propriétaire, sur 20 000 et 512 | `activity-audience-runtime` |
| Journal | Accès donnés et transmissions ont leur propre réserve. Mille accès donnés par personne et par jour ; un retrait ne se refuse jamais | `organization-audit` |
| Transmission | Refusée vers un compte suspendu | `application-administration` |
| Restriction de copie | Une analyse automatique ne la lève plus, sur toute installation | `board-classification-store` |
| En-têtes | Liaisons en direct limitées à l’adresse de la page ; `Strict-Transport-Security` | `strict-transport` |
| Relais d’appels | Un seul nom par personne, pour que les quotas du relais s’appliquent | `board-calls` |

## Décisions prises en autonomie

- **Copies liées et boîte de réception : masqué pour tous**, animateurs compris. Un rideau est commun à tout le tableau. Autre option : le montrer à qui peut l’ouvrir. Retour : `curtains`, dans `server/store.mjs`.
- **« Tout le tableau » coupé aux limites**, plutôt qu’un simple avertissement. JSON et CSV gardent tout ; les exports par zone gardent chaque zone.
- **Apostrophe visible dans un CSV** après une virgule suivie d’un signe, par exemple « Bonjour, @Marie ». Les listes « - lait » n’en prennent pas.
- **Mille accès par jour** : de quoi ranger 200 personnes dans cinq salons. Retour : `accessGrantsPerDay`.
- **30 jours pour `Strict-Transport-Security`**, sans les sous-domaines. Réglable par `CANEVIF_HSTS_SECONDS`.
- **Attente changée dans `table-csv`** : une seconde apostrophe après une tabulation.
