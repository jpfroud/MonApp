# Lot 148 — Lettres tapées à l’ouverture d’un texte rendu, et trois essais instables

**But.** Corriger ce que la CI de la 1.0.10 a montré. Aucun schéma, aucune option.

| Point | Résultat |
|---|---|
| Lettres perdues quand s’ouvre la fenêtre d’un texte rendu | **Cause** : elle ne laissait finir que les phrases commencées. Un champ tout juste ouvert, encore sans lettre, perdait le clavier. Elle attend maintenant 1,5 seconde après l’ouverture d’un champ. Si elle prend quand même le clavier à un champ ouvert, chaque lettre suivante s’y ajoute aussitôt, à l’écran, tant qu’elle garde le clavier. Essais `held-writes`, deux cas rouges sans la correction, trois moteurs |
| `http-connections` | Défaut de l’essai : il exigeait un refus avant que le serveur ait reçu `SIGTERM`. Une réponse 200 est admise avant le premier refus seulement, et une seconde au plus |
| `pod-trials`, « fin de la pause » | Mécanisme lu dans le code de l’essai, pas observé : une commande envoyée sur une liaison qui se ferme est abandonnée en silence, et n’était jamais redemandée. Elle l’est maintenant, seulement si la liaison a changé |
| `private-workshop:790`, WebKit | **Cause non établie.** 93 passages verts ici, dont 80 à deux de front. L’erreur d’origine était cachée par celle du nettoyage : l’essai la garde désormais |
| SQLite dans Node.js, CVE-2026-159452 | Aucune version stable n’embarque SQLite 3.55.0 le 31 décembre 2026 : 3.54.1 dans les branches 24 et 26, 3.55.0 dans la branche de développement seulement. Acceptée par écrit par le propriétaire, [EXC-11](../../../docs/security/controls.md#exceptions) |

## Reste

- Lettre composée, accent mort ou clavier tactile à l’instant exact où la fenêtre s’ouvre : pas essayé, la lettre peut manquer.
- Champ qui attend entre deux post-it, après Tab : la fenêtre n’attend pas, comme avant. Pas essayé.

**Relecture**, un agent neuf : aucun bloquant, trois importants, tous corrigés : lettres tapées plus tard, suite invisible avant « Fermer », essais trop dépendants de l’horloge.
