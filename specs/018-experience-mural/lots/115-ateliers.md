# Lot 115 · T141 — Présenter, voter, minuter, mode privé et activités (1.0.5)

**But.** Corriger les défauts relevés par les enquêtes sur `7ae1d12c` et rapprocher l’animation de Mural.

**État.** Tranche livrée en local, sans push, en attendant le « DÉGEL ». Fiche écrite par la sous-session : celle de la session parente n’était pas encore sur la branche.

## Résultat

| Point | Ce qui change |
|---|---|
| E30, D27 | Une page qui perd le réseau ferme avec un code propre (4006) : présentation, groupes et vue retenue attendent 30 s. La vue retenue suit aussi l’onglet revenu par un autre réseau. |
| E46 | Échap ferme les notes ou les commentaires, puis seulement la présentation. |
| E15, E48 | « La présentation est terminée. » chez les membres qui suivaient. |
| E12, E13 | Qui n’a pas rejoint une présentation range et supprime encore dans les zones. |
| E14 | La vue d’avant la présentation revient, membre comme visiteur. |
| E60, E22, K34 | Début du mode privé annoncé à qui présente pour soi ; étape cadrée sous la bande du vote ; plein écran dans la barre. |
| E64, E10 | Un texte privé à reprendre ne cache plus le vote ; les résultats attendent la fin de la manche. |
| E5 | Voix sur un objet masqué : ligne « Contenu masqué », retrait seul. |
| E1, E2, E3 | Copie liée nommée sans son texte ; texte alternatif des images ; émoji entier. |
| E49, E6, E61, K21, K42 | Réglage du vote gardé quand le rôle part ; messages périmés effacés ; types au choix aussi pour une sélection ; suppression confirmée en clair. |
| E29, E42, E43, E27 | Cases à cocher lisibles ; grille à la hauteur des réponses (14 lignes au plus) ; bandeau « Répondre » ; « 0 réponse ». |
| E11, D48, E19, H124 | Minuteur gardé pendant une coupure et après un changement de son ; double Entrée sans fausse erreur. |
| E47, D38, E9 | Collage coupé annoncé ; texte rendu si l’objet part d’un autre onglet ; cellules rendues, pas une seconde grille. |
| E51, E67 | Tracé interrompu par une perte de droit : annulé et dit. |
| K36, K68, K69 | Ordre habituel des outils ; explication aussi pour qui anime ; bouton « Terminer » à droite d’une bande pleine largeur. |
| E16, E18, E40, E41 | Un motif juste par fermeture de visite, lu par les lecteurs d’écran. |
| E17, E21, E37 | Lien prolongé : visites prolongées ; minuteur et texte rendu hors des bandes. |
| E20, E24, E34, E35, K8, K9, K35 | Émoji composé dans un nom ; clavier rendu au tableau ; noms de groupes entiers et sans étape masquée ; laser depuis un bouton ; verrou d’animation expliqué ; libellé « Bibliothèque de contenu et modèles ». |
| E28 | En partie : un message prévient que l’étape et sa consigne partent, si le plan est déjà lu sur la page. |

## Relectures

Deux agents neufs en lecture seule, produit et sécurité. Corrigés : texte d’une étape masquée gardé par le vote et montré une fois l’objet supprimé, limite de sept jours d’une visite, signal d’activité rejoué, quiz non signalé, vue retenue sur l’ancienne liaison, types de vote oubliés d’une portée à l’autre, motif d’échéance.

## Contrôles

- `pnpm build` et contrôle des textes : verts. Branche fusionnée en local (`6251081a`).
- Produit : les 671 fichiers joués une fois avant les dernières corrections. Cinq échecs, les cinq écarts attendus de PostgreSQL, présents aussi sur la tête d’origine ; les autres sont corrigés et rejoués. Après la fusion, seuls dix fichiers touchés sont rejoués : 103 essais verts, 1 ignoré.
- Navigateur : 21 fichiers de l’animation puis 137 autres sous Chromium, 16 sous Firefox et WebKit ; tous les échecs corrigés ou rejoués au vert.

## Décisions prises en autonomie

- **Visite prolongée** : l’heure d’entrée n’est pas gardée ; la limite de sept jours se compte depuis la création du lien. Au-delà, il faut rouvrir le lien. Retour en arrière : retirer `extendSessions`.
- **Second lien visiteur (E16)** : le navigateur ne garde toujours qu’une visite, la première page le dit. Écarté : un cookie par lien, qui touche à l’authentification.
- **Phrase changée (E40)** : la page a oublié l’adresse après l’entrée, par sécurité ; elle invite à rouvrir le lien au lieu d’offrir un champ.
- **Zéro** : la règle commune « 0 tableaux » est fixée par un essai ; seuls les textes des activités changent.
- **Explication du mode privé pour qui anime (K68)** et **plein écran dans la barre (K34)** reviennent sur A-30.14 et sur le lot 54.

## Non reproduits

- E50 : notes entières à 900 et 560 pixels de haut.

## Reste

- E28 : rendre l’étape et la consigne. Des déclencheurs de la base les effacent ; il faut un accord sur le schéma. Les deux essais restent inchangés.
- E66 (lettre perdue sur processeur ralenti), E62 (champ d’apparence ouverte sur un post-it verrouillé), E63 (outil Main armé après le passage en lecture) : pas joués.
- E55, E56 : téléphone couché et clavier d’un vrai téléphone.
- K10 (ajouter plusieurs objets au plan en un geste), K30 (couper les réactions pour tous).
- Vote clos, puis étape masquée, puis objet supprimé : le texte gardé avant le masquage reste lisible des membres. Le neutraliser demande de réécrire un résultat clos.
- E39 n’a pas été rejoué.
