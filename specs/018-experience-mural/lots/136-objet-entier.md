# Lot 136 · T155 — Après « Annuler », un objet revient entier (1.0.6)

**But.** Un objet supprimé puis remis par Ctrl+Z ou par le journal retrouve ce qui lui était lié. Ensuite, les constats laissés par les lots [112](112-annuler.md) et [126](126-annuler-fin.md). Une seule garde, une seule mécanique.

**État.** Partie 1 enregistrée en local, relecture de sécurité en cours. Rien de poussé avant « DÉGEL ».

## Partie 1 : la racine commune

`server/whole-return.mjs`, appelé par `writeSceneOperation` : la seule règle qui dit si un objet revient vraiment. Contenu égal à la copie de secours, gardée trente minutes ; place, taille, plan, zone, groupe et verrou ne comptent pas. Un autre contenu sous le même identifiant ne retrouve rien (TM-029).

| Numéros | Ce qui revient |
|---|---|
| G56 | Le fond d’un texte ; la page l’apprend dans le même message |
| G77 | La vue partagée d’un tableau de cellules |
| C6, E28, G47 | L’étape du plan à son rang, masquée si elle l’était, son titre et sa consigne |
| G47 | Les notes du présentateur, à chacun la sienne |
| G24, G29 | L’original d’une image recadrée ; ses recadrages s’annulent et se rétablissent encore |
| G53 | Un recadrage s’annule après un déplacement défait : l’état réel est comparé |
| G39, G43 | Le lien d’une copie, que la copie ou l’original ait été supprimé |

- **Sans schéma.** Ce qu’un déclencheur efface (original, titre, consigne) est réécrit dans sa table sous l’ancienne création, où aucune lecture ne le trouve. Il part avec la copie de secours : expiration, éviction, archivage, et une passe au démarrage.
- **1.0.5 et 1.0.4 sur la même base** : elles ignorent ces lignes, et leurs déclencheurs les effacent au retour de l’objet.
- **Droits** : aucun n’est donné ni gardé ici. Chaque lecture vérifie les siens.
- **Pas repris** : « Remplacer l’image » puis Ctrl+Z ne rend pas l’original (G29, second cas) : l’effacement est voulu quand l’image est remplacée. Réactions d’un post-it et suggestions d’un document : effacement voulu, voir G76.

Essais qui fixaient la perte, réécrits : étapes et consignes du plan, notes du présentateur, vue partagée, fonds de textes, recadrage, étapes masquées, présentation commune.
