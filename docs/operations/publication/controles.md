## Contrôles de cette version

**Parcours automatiques dans le navigateur** ([passe complète du commit](https://github.com/jpfroud/canevif/actions/runs/52971189613)), verte. Trois travaux ont échoué une fois, puis réussi sur le même commit, sans aucun changement :

- **Un parcours à plusieurs, réseau malmené**, Chromium : trois lettres tapées pendant que s’ouvrait la fenêtre d’un texte rendu se sont perdues. Défaut de Canevif, présent aussi dans la 1.0.9, pas corrigé ici.
- **Un parcours du mode privé**, WebKit : figé 90 secondes. Cause non établie ; rejoué 13 fois à part, réussi.
- **Un essai de l’arrêt du serveur** : il exige un refus avant que le serveur ait pu recevoir l’ordre de s’arrêter. Défaut de l’essai.

| Moteur | Réussis | Non joués |
|---|---|---|
| Chromium, celui de Chrome et d’Edge | 3 901 | 3 |
| Firefox | 3 858 | 46 |
| WebKit, celui de Safari | 3 862 | 42 |

**Essais du serveur**, sur un vrai PostgreSQL, dans la même passe : 4 562 réussis, 58 non joués, faute de certificats ou d’outils dans cette suite. Cinq écarts attendus : ces essais, gardés de l’ancienne base, demandent ce que PostgreSQL n’a pas.

**Scripts d’installation, sur un vrai Windows**, PowerShell 5.1 et 7, avec Docker et Kubernetes imités : réussis. Un autre programme y tient les fichiers à peine écrits, sans permettre de les effacer. La ligne à coller et `-MettreAJour` aboutissent quand même, qu’il les rende vite ou jamais. Sans la correction, les mêmes essais échouent avec le message vu en 1.0.9 ([fiche](https://github.com/jpfroud/canevif/blob/fef085cb8b6e6c161336ea99b922f12b48014aed/specs/018-experience-mural/lots/145-version-1-0-10.md)).

**Image et ZIP de ce commit** : image bâtie par la [CI du dépôt](https://github.com/jpfroud/canevif/actions/runs/52972223977). Joués sous Linux, avec PowerShell 7 et un Kubernetes jetable à trois nœuds, qui imite celui de Docker Desktop. L’adresse de GitHub y est remplacée par un serveur local : la page n’existait pas encore.

| Essai, avec les vrais ZIP | Docker | Un pod | Plusieurs pods |
|---|---|---|---|
| Depuis la 1.0.9 | Réussi, par `-MettreAJour` et par la ligne à coller | Réussi, par la ligne à coller | Réussi, par la ligne à coller |
| Retour, puis nouvelle mise à jour | Réussis | Réussis | Réussis |
| Plus longue attente sans réponse, mise à jour et retour | Pas mesurée | 10 à 14 secondes | 0,2 seconde, aucune demande refusée |

- **Jetons et liens visiteurs d’avant** : ils ouvrent encore après la mise à jour, puis après la version suivante.
- **Reconnexion** : aucune depuis la 1.0.4. Une fois depuis la 1.0.3 ou avant, en HTTPS.
- **Image** : démarrage sans privilège et en lecture seule ; sauvegarde rendue ; installation neuve avec Docker ; script de mise à jour Linux.
- **Failles**, base du 31 décembre 2026 : aucune critique, une haute, CVE-2026-146838, acceptée par le propriétaire du projet jusqu’au 24 mars 2027 ; aucune de Node.js 24.24.0 d’après OSV ; aucun secret. L’image de PostgreSQL ne fait pas partie du paquet ; elle est celle de la 1.0.9, avec 20 failles hautes ou critiques, toutes acceptées au [registre](https://github.com/jpfroud/canevif/blob/fef085cb8b6e6c161336ea99b922f12b48014aed/docs/security/controls.md) (EXC-07 à EXC-10). L’accord EXC-10 ne couvre pas la bibliothèque SQLite que contient Node.js : voir ce registre.
- **Pas rejoué sur cette version**, dont seuls les scripts et les textes changent depuis la 1.0.9 : mise à jour depuis la 1.0.8 et les versions d’avant ; les 229 tables comparées ; réseau malmené, gestes au hasard, pages et serveurs de deux versions ; 120 personnes qui écrivent ensemble ; PowerShell tué à chaque commande de la mise à jour ; HTTPS et lien visiteur en installation neuve ; une vraie mise à jour entière sous Windows.
- **Quel programme tenait le fichier** sur le PC où la 1.0.9 s’est arrêtée : pas établi.
- **Relecture de sécurité** : par des agents, dans le code seulement. **Une relecture humaine reste à faire.**

**Jamais essayés** : cette version sur un vrai Docker Desktop, un vrai OpenShift, un cluster de plusieurs vraies machines, un vrai processeur trop ancien, un vrai Safari ou un vrai téléphone.
