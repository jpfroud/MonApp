# Conserver l’intention de verrouillage dans le menu

Ce correctif couvre les critères VS1 à VS4 des [verrous de sélection](selection-lock.md). La règle s’applique aussi au menu ouvert par **Maj + F10** ou par clic droit.

## Critères d’acceptation

- Un éditeur sélectionne un rectangle A et une ellipse B verrouillés avec un texte C libre. Il maintient **Espace** ou le bouton principal de la souris sur **Verrouiller la sélection**.
- Un autre éditeur déverrouille A. Le libellé reste identique car C est encore libre. Au relâchement, le service doit recevoir la révision et les états observés au début du geste. Il refuse le lot entier, A et C restent libres, B reste verrouillé et aucune annulation locale ne s’ajoute.
- Après le message de conflit, le focus revient au canevas. Une nouvelle ouverture du menu et un appui sur **Entrée** permettent de verrouiller les trois objets à partir de leur état actualisé.

## Correction et vérification du 14 décembre 2026

- [x] Reproduire sur Chromium avec deux comptes de test. Pour chacun des deux gestes, la commande reprenait la révision 1 au lieu de 0 et le serveur acceptait deux écritures supplémentaires à la révision finale 3.
- [x] Partager la [capture à l’appui](../../src/use-press-action.ts) de la [barre](../../src/App.tsx) avec les commandes de verrouillage de sélection du [menu](../../src/BoardContextMenu.tsx). Les autres commandes du menu continuent de lire leur action au clic. Les droits et le contrat du service restent inchangés.
- [x] Vérifier les [deux gestes et la reprise](../../tests/browser/menu-lock-press.spec.mjs) sur Chromium, Firefox et WebKit. Les six passages confirment un refus HTTP 409, une révision maintenue à 1 et une reprise volontaire réussie. Les 21 passages voisins sur le menu, les verrous et la mise en forme ont aussi réussi. Le typage et la construction Vite ont réussi localement.
