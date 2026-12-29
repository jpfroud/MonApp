# Lot 138 · T161 — Préparer la 1.0.6

**But.** Relire ensemble les lots réunis pour la 1.0.6, corriger, éprouver, puis geler avec la rigueur de la [1.0.5](132-version-1-0-5.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** En cours. Sur la branche : lots 122, 125, 135 et 136.

**Règle d’arrêt.** Bloque un défaut nouveau par rapport à la 1.0.5, ou une perte par un geste ordinaire. Le reste va dans les limites connues.

## Relecture de l’ensemble

À remplir.

## Rouges de CI, causes établies

| Rouge | Cause |
|---|---|
| `pod-relay`, 1012 au lieu de 1008 | L’essai. Une personne retirée du tableau : le pod qui porte sa page l’apprend aussi par la base et peut la couper (1012) avant que l’adieu du pod du tableau (1008) ne lui parvienne. Rejoué à coup sûr en retardant cet adieu de 40 ms. Relais inchangé depuis la 1.0.5. Dans les deux cas, plus rien n’arrive à la page et chaque pod refuse son retour ; l’essai vérifie maintenant ces deux points, qu’il ne regardait pas |

## Bancs à graines neuves

À remplir.

## Page d’une version, serveur de l’autre

- Vraie 1.0.5 (`1fe58579`) et tête (`724aca30`), lots 122, 125 et 136 : cinq parcours sur cinq, dans les deux sens. À rejouer sur l’ensemble.

## Décisions prises en autonomie

Aucune pour l’instant.

## Reste

- Une relecture humaine de la sécurité reste à faire.
