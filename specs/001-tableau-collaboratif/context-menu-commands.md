# Menu contextuel des objets

- [x] MC1 · Copier et appliquer le style depuis le clic droit pour les formes et textes natifs, avec les mêmes familles compatibles, permissions et historique que la palette et les raccourcis. Les lecteurs, copies indisponibles et cibles verrouillées ne reçoivent pas d'action d'écriture.
- [x] MC2 · Les actions courantes (dont le déplacement et le verrou courant d'une note) précèdent les commandes de forme et les sections avancées. Les actions d'un même groupe sont contiguës, avec l'ordre interne existant. Les commandes restent accessibles en un clic et au clavier.
- [x] MC3 · Les actions ayant un raccourci réellement pris en charge affichent leur raccourci sur ordinateur et l'annoncent aux technologies d'assistance. Les commandes conservent leurs noms accessibles, le menu reste dans l'écran et les noms servent à sa navigation par initiale. Sur tactile, les indications de clavier ne réduisent pas la place disponible.

Réutiliser les fonctionnalités existantes et les vérifier sur les menus de sélection, forme, note, lecteur et tactile. Aucun changement de modèle, d'API ou d'autorisation.

TypeScript, Vite et 159 parcours navigateur réussis initialement, six scénarios historiques conditionnels sur les moteurs, trois fixtures du groupe d’actions courantes à adapter. Le rejeu des trois fixtures après ajout des actions directes réussit sur Chromium, Firefox et WebKit. 162 scénarios distincts exécutés avec succès. Les tests de copie de style des notes, formes et connexions passent.
