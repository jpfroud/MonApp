# Choisir les périphériques d’un appel

L’utilisateur admis dans un appel peut choisir le microphone et la caméra accessibles à son navigateur. L’audio reçu peut être dirigé vers une sortie disponible lorsque le navigateur permet de la choisir. [Appels vidéo Miro](https://help.miro.com/hc/en-us/articles/21992143796754-Video-calls)

## Exigences

- **FR-001** Le volet de l’appel présente des commandes nommées pour les entrées. Le système reste le choix initial. Ouvrir les réglages et choisir une entrée coupée ne demande aucune capture. Les préférences sont locales à la durée de l’appel.
- **FR-002** Choisir une nouvelle entrée pendant sa transmission remplace la piste pour les participants sans nouvelle négociation. Une acquisition ou un remplacement refusé conserve la sélection et la piste précédente pour les connexions encore valides. Une piste candidate ne transmet des médias qu’après acceptation des remplacements.
- **FR-003** La coupure, la déconnexion et le retrait d’accès annulent toute acquisition en attente. Le partage d’écran arrête la caméra et conserve le choix pour sa prochaine activation volontaire. Une disparition confirmée d’une entrée choisie sélectionne la valeur système et coupe l’entrée. Une liste que le navigateur ne détaille plus conserve la préférence de la session.
- **FR-004** Le navigateur fournit la liste des sorties accessibles. L’autorisation d’une autre sortie utilise le sélecteur natif lorsqu’il existe. La sélection agit sur les médias distants de l’appel, conserve la dernière sortie confirmée en cas d’échec et revient à la sortie système si le périphérique disparaît.
- **FR-005** Les commandes natives fonctionnent au clavier et exposent leurs noms et erreurs aux lecteurs d’écran. Les identifiants et libellés restent dans la mémoire de l’appel côté navigateur. Les règles d’accès et de signalisation actuelles s’appliquent.

## Acceptation

- **AC-001** Rejoindre, ouvrir les réglages au clavier et sélectionner deux entrées coupées. Aucun appel de capture avant activation. Vérifier la contrainte de périphérique appliquée à chaque activation.
- **AC-002** Remplacer une piste en présence de plusieurs participants. Vérifier l’acceptation avant transmission de la piste candidate et la restauration de la piste précédente après un refus sur un seul expéditeur.
- **AC-003** Retarder une acquisition et quitter l’appel ou perdre l’accès. La résolution tardive libère les pistes. Partager puis arrêter l’écran. La caméra reste coupée et reprend la préférence lors d’une activation volontaire.
- **AC-004** Simuler une disparition, une liste sans identifiants et un refus d’autorisation de sortie. Vérifier le retour au choix système, la conservation de la préférence dans le cas masqué et l’absence de commande de sortie lorsque l’API manque.
- **AC-005** Continuer les recettes existantes de signalisation et de permissions. La qualification des appels à 25 participants relève d’un lot consacré à l’architecture média.
