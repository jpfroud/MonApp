# Navigation compacte des vues du tableau

- [x] NV1 · Les propriétés, la recherche, les commentaires et le plan de présentation gardent un bouton distinct dans une seule ligne du volet. Le titre du volet indique la vue active; l'état du bouton correspondant est visible. Les icônes restent accessibles aux technologies d'assistance et disposent d'un libellé de survol.
- [x] NV2 · Les autres vues restent accessibles depuis le menu contextualisé existant. Les parcours focus, clavier, lecteur, fermeture et perte de droits restent inchangés.
- [x] NV3 · La ligne tient sans défilement à 350 pixels. Les cibles tactiles gardent au moins 40 pixels de hauteur et les boutons restent dans le volet à toutes les largeurs. Les contrôles du canevas et le plan mobile conservent leurs comportements.

Réutiliser `BoardPanelNavigation`, ses icônes et son menu. Aucun changement de modèle, d'API, d'autorisations ou d'état de navigation.

TypeScript, Vite et 45/45 parcours Chromium, Firefox et WebKit de navigation, ouverture de panneau, focus, recherche et plan de présentation. Les tests à 350 et 1 280 pixels confirment la même ligne et les cibles tactiles.
