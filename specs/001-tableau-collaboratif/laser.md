# Pointeur laser temporaire

Complément de T035. Mural réserve **H maintenu** aux animateurs sur [Windows](https://support.mural.co/s/article/keyboard-shortcuts) et [Mac](https://support.mural.co/s/article/Keyboard-shortcuts-Mac). Le [pointeur suit le curseur](https://support.mural.co/s/article/introduction-to-facilitation). Canevif garde les droits de son laser, y compris les restrictions de pilotage pendant une présentation.

## Critères d’acceptation

- Sur le canevas, **H** bref active la main. **Alt+M** continue d’alterner la main et la sélection. Les combinaisons comme **Ctrl+Alt+H**, la saisie et les gestes déjà engagés gardent la priorité.
- Quand le laser est disponible, maintenir **H** pendant 250 ms, ou appuyer sur le pointeur pendant le maintien, permet de montrer un emplacement puis de tracer au survol sans dessiner d’objet. Le délai est un choix de Canevif pour distinguer l’appui bref. En présentation, le maintien fonctionne aussi depuis les commandes. Une pression brève y conserve l’outil courant.
- Le lecteur voit la traînée sans révision du tableau. Relâcher **H**, appuyer sur **Échap**, perdre le focus, annuler le geste ou perdre le droit au laser interrompt le partage et conserve l’outil encore autorisé. L’autorépétition après interruption ne relance rien. L’annulation par **Échap** maintient la présentation.
- Les lecteurs ne peuvent pas émettre de laser. L’aide clavier indique le geste aux utilisateurs qui peuvent le faire. Les contrôles et les messages du laser existant restent inchangés.
- Si l’un des deux clics est effectué au laser, le double-clic ne crée et n’ouvre aucune note, même quand **H** est relâché avant le bouton de la souris. Sur écran tactile, le premier doigt trace jusqu’au point de levée. Un second contact ne détourne pas le tracé.

[Parcours navigateur](../../tests/browser/laser.spec.mjs)
