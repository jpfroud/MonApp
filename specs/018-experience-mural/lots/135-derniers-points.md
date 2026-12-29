# Lot 135 · T154 — Derniers points de confidentialité et de charge

**But.** Version 1.0.6. Aucun changement de schéma, aucune option allumée.

**État.** Points 1 à 10 faits. Reste à accorder avec le lot 131.

## Fait

| Sujet | Règle retenue | Essais |
|---|---|---|
| Fichier d’un tableau téléchargé | Une ligne au journal par personne, tableau et jour UTC, seul, dans un lot ou en PowerPoint modifiable ; écrite avant l’envoi, dans sa propre réserve | `board-export-audit` |
| Inscriptions | 300 par réseau en cinq minutes (cent jusqu’au lot 138), contre 500 connexions, réglable (`CANEVIF_REGISTRATIONS_PER_NETWORK`). Après vingt réponses « déjà un compte », un refus qui ne nomme plus l’adresse ; les adresses neuves passent encore | `sign-in-shares` |
| Phrase d’un lien visiteur | Seules les fausses comptent. Un lien assailli garde une part aux réseaux qui ne se sont pas trompés | `passphrase-tries`, `visitor-links` |
| Déconnexion | Le navigateur oublie l’usage du compte, dans tous ses onglets ; un travail pas encore envoyé reste chiffré et revient à son auteur | parcours `account-traces` |
| IA fermée hors des espaces | Créer son espace ne la rouvre plus : l’exploitation nomme les espaces autorisés (`CANEVIF_AI_SPACES`) | `board-ai` |
| Tableaux et versions intégrés (options éteintes) | Une réponse par publication, préparée dans un poste ; droit relu à chaque demande et après la préparation. 250 lecteurs par réseau, 300 par publication, 900 en tout ; au-delà, le transfert presque arrêté cède sa place. Un contenu partagé ne compte qu’une fois en mémoire, et les contenus successifs retenus par des lecteurs lents ont 96 Mio au plus | `embed-answers`, `version-embeds` |
| Étapes masquées dans les exports | PNG, JPEG, SVG, PDF, PowerPoint et CSV : contenu pour qui peut révéler, rideau pour les autres. Table des cartes, Kanban, chronologie, accessibilité, images et prototype ne montrent pas non plus ce qu’on ne peut pas révéler. Un document sous une étape masquée ne s’exporte pas non plus | parcours `hidden-step-exports`, `presentation-pptx-editable-endpoint` |
| Tableau gelé | Sa transcription ne se retire ni ne se remplace | `attachment-transcripts` |
| Table des droits | 29 demandes ajoutées, dont deux variantes d’une même adresse | `access-matrix` |
| Exports par zone, partie tracée | Coupés aux limites du canevas, comme « Tout le tableau » ; une zone du dehors n’a pas de page | parcours `hidden-content-exports` |

**Aucun droit faux** trouvé par la table complétée. `PATCH …/versions/{id}` y figurait déjà ; il y manquait le rétablissement d’un texte.

**Déjà réglé avant ce lot** : le lien visiteur comptait par réseau (lot 109), mais comptait aussi les phrases justes.

## Charge (point 10)

Même machine, quatre cœurs, PostgreSQL local, données inventées, une ou deux passes : retenir les ordres de grandeur. Plus long arrêt du fil principal, clients dans un autre processus.

| Mesure | Avant | Après | Changement |
|---|---|---|---|
| F29 · 20 pages qui ouvrent en boucle 5 000 objets, 5 Mo | 188 à 197 ms | 19 à 23 ms | Le tableau s’encode une fois, dans un poste ; toutes les pages reçoivent les mêmes octets |
| F29 · 10 000 objets, 13 Mo | 368 à 485 ms | 122 à 195 ms | De même |
| I27 · version nommée de 14 Mo | 124 à 127 ms | 18 ms | Écrite dans un poste |
| F50 · PowerPoint modifiable, 500 objets, 5 à la fois | 493 ms | 12 ms | Lu dans un poste ; une étape masquée entre-temps retient le fichier |
| I30 · dupliquer 5 000 objets dans une base neuve | 19 à 22 s | 1,1 s | Une table vide ne s’analyse plus à l’installation |

**I30, cause.** L’installation lançait `ANALYZE` sur des tables vides. PostgreSQL retenait « zéro ligne » et parcourait toute la table à chaque objet ajouté, jusqu’à la première analyse automatique, une minute environ. Sans mesure du tout, il suit la clé.

**Relecture indépendante** : aucun bloquant ni important, cinq mineurs. Corrigé : une version ne s’écrit plus si la page est partie pendant l’attente. Laissés : un objet glissé sous une étape déjà masquée pendant la lecture d’un PowerPoint modifiable y figure encore, comme s’il avait été demandé un instant plus tôt ; plusieurs versions du même tableau demandées ensemble attendent en mémoire, 32 au plus par compte ; à plusieurs pods, une attribution retirée pendant une ouverture peut se voir jusqu’à la modification suivante ; les morceaux d’un gros tableau n’ont pas d’essai de coupure en plein envoi. Une base installée avant la 1.0.6 garde son « zéro ligne » jusqu’à la première analyse automatique.

**Restent** : une version automatique s’écrit encore depuis le fil principal, car elle peut en retirer d’autres tableaux ; pendant qu’une version s’écrit, les autres tableaux attendent leur tour d’écriture, comme avant.

## Décisions prises en autonomie

- **Fermer l’IA hors des espaces demande une liste.** Une installation réglée ainsi sans liste perd l’IA dans tous ses espaces à la mise à jour. Autre option : garder l’IA dans les espaces déjà créés, sans pouvoir distinguer les bons. Retour : `authorized`, `server/ai/board-ai.mjs`.
- **Message neutre après vingt « déjà un compte »**, choix du pilotage. Le plafond d’inscriptions continue de s’appliquer.
- **Un tableau long à préparer sert la même image quatre fois ce temps, deux secondes au plus.** Une étape qu’on masque ou un droit retiré n’attendent jamais ; un objet supprimé, ou glissé dans une étape déjà masquée, peut attendre ces deux secondes.
- **Lectures de tableaux intégrés : 6 000 par minute et par réseau** en direct, 1 200 pour une version. À 400, une salle de quarante lecteurs s’arrêtait. Le jeton se vérifie avant de prendre une place.
- **Une première transcription s’ajoute à un tableau gelé** : elle ne détruit rien.
- **« Déjà vu » du guide d’accueil gardé** à la déconnexion, sans quoi il se rouvrirait chaque fois. Les réglages d’outils restent aussi ; le tri de l’accueil s’oublie.
- **Exports par zone** : remplace la décision du lot 111 qui gardait chaque zone entière. JSON et CSV gardent tout.
- **Vues de tableau gardées dans le navigateur** : chiffrées, elles restent après la déconnexion, comme le travail pas encore envoyé. « Identité vérifiée » aussi, qui ne contient qu’une date.
- **PowerPoint modifiable** : les objets entièrement dehors sont retirés ; un objet à cheval reste entier, faute de pouvoir le couper.

## Relectures de sécurité

Cinq relectures indépendantes, en lecture seule, dont deux par un agent neuf. Tous les points bloquants et importants sont corrigés. Les dernières corrections, sur l’affichage des étapes masquées, n’ont pas été relues. Les mineurs restants sont suivis par le pilotage.

## Limites

- **Images, PDF, CSV et JSON préparés dans le navigateur** : aucune trace au journal, le serveur ne les voit pas.
- **Image d’une zone ou d’une sélection**, demandée depuis sa barre : pas d’avertissement préalable pour la personne qui anime.
- **CSV des votes** : un contenu masqué y reste « Contenu masqué », même pour qui anime.
- **CSV, organigramme, Mermaid et Visio d’une sélection** ne suivent pas les limites du canevas ; le PDF de zones choisies ne dit pas qu’une zone du dehors a été laissée.
- **Plafond d’inscriptions** : derrière un relais qui cache l’adresse des personnes, toute l’installation le partage.
- **Table des droits** : elle prouve les refus ; pour les admis, elle prouve seulement que le droit ne bloque pas.

## Reprise

- À accorder avec le lot 131, une fois celui-ci fusionné.

## Contrôles, 28 et 29 décembre 2026

- **Point 10** : suite produit entière, avant la fusion des lots 133 et 138. Deux échecs du lot, dans des essais qui attendaient un contenu d’un seul bloc, accordés puis verts. Trois hors du lot : `user-guide`, réglé par la fusion, `organization-sso-runtime` et `scim-runtime`, présents aussi sur la branche commune à `773a0e56`. Après la fusion : fichiers touchés seulement. `board`, `present-together`, `presentation-pptx-editable` et `hidden-step-exports` sous les trois moteurs, avant la fusion.
- **Avant l’envoi du point 10**, sur `3ef6fa3c` : 27 fichiers d’essais, 253 réussis, un écart attendu ; huit parcours sous chacun des trois moteurs, sans échec.

- Preuve par l’échec : les essais serveur échouent sur la version d’avant. Les deux parcours navigateur n’y ont pas été joués.
- `account-traces`, `hidden-content-exports` et `last-view` sous Chromium, Firefox et WebKit ; `pdf-text`, `frame-image-export`, `replication-exports`, `board-ai`, `account-sessions` et `kept-typing` sous Chromium.
- `pnpm check`, compilation, `pnpm check:texts`, détection de secrets. `version-embed` et `version-embed-frame` sous les trois moteurs.
- **250 lecteurs d’une publication** : plus long arrêt 46 ms en direct, 50 ms pour une version, clients d’essai compris. L’ancien code en refusait une partie (429).
- **Suite produit entière**, 29 décembre 2026, avec la 1.0.5 et le lot 125 : 4 305 essais, 4 242 réussis, 58 ignorés, cinq écarts attendus, aucun autre échec. Après la fusion du lot 122, seuls les fichiers touchés sont rejoués.
- `hidden-step-exports`, un essai par format : chacun échouait avant la correction. Sous les trois moteurs, avec `card-table`, `kanban`, `timeline`, `board-accessibility`, `images-panel` et `prototype`.
