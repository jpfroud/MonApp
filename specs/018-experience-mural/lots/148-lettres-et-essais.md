# Lot 148 — Lettres tapées à l’ouverture d’un texte rendu, et trois essais instables

**But.** Corriger ce que la CI de la 1.0.10 a montré. Aucun schéma, aucune option.

| Point | Résultat |
|---|---|
| Lettres perdues quand s’ouvre la fenêtre d’un texte rendu | **Cause** : elle ne laissait finir que les phrases commencées. Un champ tout juste ouvert, encore sans lettre, perdait le clavier. Elle attend maintenant 1,5 seconde après l’ouverture d’un champ. Si elle prend quand même le clavier à un champ ouvert, les lettres suivantes rejoignent les textes rendus. Essais `held-writes`, deux cas rouges sans la correction, trois moteurs |
| `http-connections` | Défaut de l’essai : il exigeait un refus avant que le serveur ait reçu `SIGTERM`. Une réponse 200 est admise avant le premier refus seulement |
| `pod-trials`, « fin de la pause » | Mécanisme lu dans le code de l’essai, pas observé : une commande envoyée sur une liaison qui se ferme est abandonnée en silence, et n’était jamais redemandée. Elle l’est maintenant, seulement si la liaison a changé |
| `private-workshop:790`, WebKit | **Cause non établie.** 93 passages verts ici, dont 80 à deux de front. L’erreur d’origine était cachée par celle du nettoyage : l’essai la garde désormais |
| SQLite dans Node.js, CVE-2026-159452 | Aucune version stable n’embarque SQLite 3.55.0 le 31 décembre 2026 : 3.54.1 dans les branches 24 et 26, 3.55.0 dans la branche de développement seulement. Rien n’est accepté |

## Reste

- Un texte tapé dans l’instant qui suit l’ouverture de la fenêtre, puis « Fermer » aussitôt : la fenêtre se ferme avec lui, comme pour tout texte rendu.
