# Cadrage et repères du canevas

Après avoir recueilli des idées, un membre peut cadrer un post-it précis, reprendre une échelle connue et ajuster ses repères personnels depuis le canevas.

- **CV1 · Cadrer un post-it.** Sur un post-it sélectionné seul, le bouton **Ajuster à la sélection** de la barre flottante applique le même cadrage que le clic droit et **Alt+2**. L’action est accessible à l’éditeur et au lecteur membre, au clavier et au toucher. Le focus revient au canevas. La sélection est conservée. Lors du retrait du droit d’édition, le focus revient au canevas si le contrôle actif disparaît. [Cadrer un post-it dans Mural](https://support.mural.co/s/article/zoom-in-to-a-sticky-note)
- **CV2 · Choisir une échelle.** Le pourcentage ouvre un menu de 25, 50, 75, 100, 125, 150 et 200 %. Choisir une valeur conserve le centre de la vue dans les limites du canevas. **100 % · Taille réelle** recentre le contenu selon le comportement de la commande de remise à 100 %. Dans un cadre borné, le pourcentage effectif tient compte du minimum de zoom. Le niveau courant est indiqué lorsqu’il correspond à un choix. Le menu s’utilise au clavier et au toucher. Une validation ou Échap rend le focus au bouton. [Niveaux de zoom dans Mural](https://support.mural.co/s/article/navigate-your-mural-and-canvas)
- **CV3 · Régler les repères.** Le menu du fond propose **Afficher la grille** et **Aligner les gestes sur la grille**. Les deux états suivent les réglages de l’apparence. Masquer la grille conserve le motif et la préférence d’aimantation de la session. L’aimantation est indisponible tant que la grille est masquée. Les réglages s’enregistrent dans le navigateur pour le compte courant. [Grille et aimantation dans Mural](https://support.mural.co/s/article/navigate-your-mural-and-canvas)

## Mise en œuvre

Le cadrage réutilise la commande de sélection de la caméra. Les niveaux de zoom passent par le calcul d’ancrage et de bornes de la caméra. Le menu de zoom reprend le menu contextuel ancré. Le menu du fond reprend les réglages locaux de la grille et leurs états. Ces actions ne changent ni la scène ni sa révision partagée.

## Vérification

[Parcours navigateur](../../tests/browser/canvas-view-controls.spec.mjs) · [Navigation bornée](../../tests/browser/breakout-navigation-lock.spec.mjs) · [Apparence du tableau](../../tests/browser/board-appearance.spec.mjs) · [Molette et pavé tactile](../../tests/browser/canvas-wheel.spec.mjs)

Les 18 passages ciblés de la version finale réussissent sur Chromium, Firefox et WebKit. Les 31 passages sur les limites du canevas, la molette, l’apparence et les nouveaux gestes réussissent aussi. Le parcours à deux contacts réels de ce banc est réservé à Chromium. TypeScript et Vite réussissent.
