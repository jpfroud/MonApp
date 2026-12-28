# Lot 133 · Cartes mentales, zones et suite du lot 121 (T152)

La fiche annoncée par le pilotage n’était pas sur la branche : celle-ci a été écrite pendant le lot.

Version visée : 1.0.6. Base : `e6806f98`. Première tranche faite ; le reste est listé en bas.
Source : enquêtes K, B, C, D et I jouées sur `7ae1d12c`.

## Résultat

| Numéro | Ce qui change |
|---|---|
| C24 | Un nœud suit la taille, la graisse et l’italique de son texte. Annuler rend sa taille et la place de ses enfants. Un seul nœud à la fois : voir « Décisions » |
| C43 | Verrouiller ou déverrouiller une carte emporte sa branche repliée, au verrou ordinaire |
| C48 | Un nœud supprimé puis rétabli après le départ de son parent revient et commence sa propre carte |
| C55 | « Zone seule » part même autour d’un objet verrouillé, qui ne bouge pas. Annuler l’y range de nouveau |
| K61 | Une zone rangée dans une autre s’ajoute au plan, depuis son menu et depuis le volet, sous la zone qui la tient |

C24, cause : le lot 113 l’avait retiré parce que l’annulation ne rendait rien. Une taille implicite (17) et la même taille écrite comptaient pour deux états, et un nœud qui rétrécissait en hauteur en s’élargissant notait une poussée de trop.

## Décisions prises en autonomie

- **K61, zone qui tient absente du plan** : elle s’ajoute d’abord, puis la zone choisie dessous, sur trois niveaux au plus. Autre option : une étape de premier rang ; elle changerait la lecture du plan pour les pages ouvertes et ferait revenir des étapes aujourd’hui masquées par le retrait de leur zone. Retour : `outlineArrival`, `src/App.tsx`, et `holdsNested`, `server/presentation-outline.mjs`.
- **C24, plusieurs nœuds choisis** : ils gardent leur taille, comme avant. Le serveur compare la taille lue au moment du geste, et l’ajustement rendrait l’annulation impossible (trouvé à la relecture).
- **C43, verrou d’animation** : il ne prend toujours que les nœuds visibles ; la branche repliée suit au verrou ordinaire, comme le contenu d’un tableau.
- **C55** : une grille ou une zone verrouillée refuse encore, avec le message d’avant. Un objet verrouillé après « Zone seule » revient lui aussi à l’annulation s’il tient en entier dans la zone ; si l’animation le retient, la zone revient sans lui. Un visiteur garde le refus d’avant.
- **C49** : le nœud orphelin n’est pas empêché ; il s’affiche comme une carte et ne se perd plus (C48).

## Contrôles

- `tsc`, compilation, textes.
- **Parcours `cards-and-areas`**, nouveau : ses cinq premiers essais de correction échouent sur la version d’avant. Un autre garde l’annulation d’une mise en forme commune, qui marchait déjà.
- **Trois moteurs**, sept fichiers (cartes, plan, « Zone seule ») : 46 sur 46 sous chacun. Une trentaine d’autres fichiers de zones et de plan sous Chromium, avant la relecture.
- **Suite produit entière**, une fois, avant la dernière fusion : 4 184 essais, 4 120 réussis, 58 ignorés, 6 échecs, dont 5 écarts attendus du pont. Le sixième, `organization-sso-runtime`, échoue aussi sur la branche commune sans ce lot (`0a0de2e4`) : le message d’`oidc.mjs` ne commence plus par « OIDC ». À corriger par son lot.
- Trois essais serveur décrivaient l’ancien refus : deux pour la zone emboîtée au plan, un pour l’objet verrouillé. Réécrits.
- `mind-map:126` et `mind-map-chosen-size:26` ont changé avec C24 : le premier compare à part les places des nœuds, rendues exactes après toutes les annulations.
- **Relecture indépendante** : un défaut bloquant (annulation d’une mise en forme commune), deux importants (verrou d’animation d’une branche repliée, objet retenu après « Zone seule »), cinq conseils. Tous corrigés. Le verrou d’animation levé sur une branche repliée a son essai, rouge sans la correction.
- **390 px** : nœud agrandi, menu « Ajouter à » et message d’ajout au plan regardés, rien ne déborde des barres.

## Reste

- Cartes : C72 et C40 (étape masquée), C41 (Tab refusé), K64 (deux Tab au même instant), C26 (nœud étiré sur ses voisins), C49 au serveur.
- Zones : K63, C5, C11, C42 ; B7 dans ses cas restants.
- Partie 3 entière, après la fusion du lot 121 : K59, K32, K77, K27 ; B4, B17, B46, B49, B52 ; C29 à C32, C73 ; D5, D34 ; I9, I12, I29 ; I22, proposition seulement.
- Aucun de ces numéros n’a été rejoué ici : ni confirmé ni écarté.
