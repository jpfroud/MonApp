# Enchaîner les connecteurs avec C

Complément du [tableau collaboratif](spec.md). Les leçons Mural montrent comment [relier plusieurs objets](https://learn.mural.co/lessons/connect-concepts-with-lines-and-arrows) et [tracer dans le sens du glisser](https://learning.mural.co/lessons/faster-co-creation-with-shortcuts). La [fiche clavier Windows](https://support.mural.co/s/article/keyboard-shortcuts) décrit également **Ctrl+Alt+C**.

## Critères d’acceptation

- **CM1** Quand le canevas a le focus, un membre autorisé maintient **C** seul. Le curseur et le bouton Connecteur indiquent l’outil temporaire. Deux glissers successifs de A vers B puis de B vers C créent deux liaisons ancrées dans ce sens. Chaque liaison s’annule séparément. La touche seule, sa répétition et un clic sans glisser ne créent rien.
- **CM2** Relâcher **C** rend l’outil choisi. Si un glisser est en cours, il se termine en connecteur au lâcher du pointeur, puis l’outil précédent revient. **Échap**, la perte du focus ou le retrait du droit interrompent le geste sans écriture. L’autorépétition ne le réactive pas. Depuis Note, le format choisi et le focus du canevas sont conservés sans reprendre un dépôt de couleur interrompu. Si un clic sur deux a utilisé **C**, le double-clic n’ouvre pas l’éditeur.
- **CM3** La saisie, la composition de texte, les autres raccourcis et les gestes déjà engagés gardent la priorité. **L** et **Ctrl+Alt+C** sans sélection arment toujours le connecteur habituel. Avec une sélection compatible, **Ctrl+Alt+C** copie toujours le style. Pendant le maintien de **C** sans glisser, un appui bref sur **H** active la main. Un appui long sur **H** active le laser autorisé et rend l’outil choisi au relâchement.
- **CM4** L’aide clavier indique le geste aux membres autorisés à créer une liaison. La lecture seule et les restrictions d’atelier restent effectives. Les outils des visiteurs restent inchangés.

## Plan technique et revue GStack plan-eng-review

L’outil choisi reste en mémoire pendant le maintien. Le canevas distingue la touche enfoncée du glisser en cours afin que le relâchement du clavier ne transforme pas le tracé en déplacement. L’annulation libère la capture du pointeur. Le calcul des extrémités, les contrôles d’atelier, la commande de création et l’historique sont ceux du connecteur existant. Aucun changement de données, de protocole ou de droit. Aucun écouteur de frappe global ni recherche d’objet supplémentaire pendant le survol.

Le laser et la palette suivent l’outil choisi. Quand **H** remplace **C**, le retour de l’outil choisi ne coupe donc pas le minuteur de **H**. Suspendre la palette interrompt un éventuel glisser de couleur, garde son format et évite de reprendre le focus du canevas. Chaque clic mémorise l’usage du laser ou du connecteur temporaire dès l’appui du pointeur.

`C → outil temporaire → glisser → création habituelle → maintien ou retour à l’outil choisi`

Une extrémité déposée sur le fond reste libre. Le [menu de formes de Mural](https://learning.mural.co/courses/getting-started) est hors périmètre. Canevif permet déjà de prolonger une forme depuis Propriétés et d’insérer une étape dans une liaison.

## Tâches et vérifications

- [x] CM1–CM2 · Vérifier deux connexions consécutives, le retour à l’outil, le relâchement pendant le glisser, l’annulation et la perte du focus.
- [x] CM1–CM4 · Raccorder le maintien au canevas, à la barre et aux raccourcis en conservant les contrôles existants.
- [x] CM3–CM4 · Vérifier les raccourcis, la saisie et le retrait des droits, puis exécuter le typage, le build et les scénarios Playwright ciblés sur trois moteurs.

Le 14 décembre 2026, les 18 passages ciblés ont réussi sur Chromium, Firefox et WebKit. Les [gestes et raccourcis](../../tests/browser/canvas-context-menu.spec.mjs) couvrent aussi la composition de texte, le maintien interrompu et la main conservée lors du passage en lecture seule. Les essais de [restriction d’atelier](../../tests/browser/workshop-tools.spec.mjs), du [laser temporaire](../../tests/browser/laser.spec.mjs) et du [connecteur visiteur sous HTTPS](../../tests/browser/visitor-connectors.spec.mjs) complètent ce contrôle. TypeScript et Vite ont réussi. L’avertissement de Vite sur la taille de certains fichiers était déjà présent. Ces preuves locales ne valent ni revue indépendante ni CI complète.

La revue indépendante de `d47bff5` a relevé trois écarts. Quatre essais Chromium les ont reproduits avant correction. Les deux appuis sur [H pendant le maintien de C](../../tests/browser/laser.spec.mjs), la [reprise de la palette](../../tests/browser/sticky-palette.spec.mjs) et les [deux ordres de clics](../../tests/browser/canvas-context-menu.spec.mjs) font désormais partie des scénarios de régression. Après correction, les 27 passages ciblés sur les trois moteurs, le typage et le build ont réussi.
