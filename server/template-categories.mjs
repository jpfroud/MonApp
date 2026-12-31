/**
 * Catégories des modèles, dans l’ordre d’affichage ; leurs noms sont dans src/templates/template-data.ts. La clé s’enregistre avec chaque
 * modèle : ajouter seulement, ne pas renommer. `way` : une façon de travailler ; les autres sont des cas d’usage.
 */
export const templateCategories = Object.freeze([
  { id: 'strategy' },
  { id: 'planning' },
  { id: 'product' },
  { id: 'research' },
  { id: 'ideas' },
  { id: 'prioritizing' },
  { id: 'solving' },
  { id: 'teams' },
  { id: 'meetings' },
  { id: 'reviewing' },
  { id: 'connecting' },
  { id: 'learning' },
  { id: 'diagrams' },
  { id: 'other' },
  { id: 'agile', way: true },
  { id: 'design-thinking', way: true },
  { id: 'project', way: true },
  { id: 'services', way: true },
]);
export const templateLimits = Object.freeze({ name: 80, description: 240, personal: 50, space: 200, spaceEach: 50, bytes: 100 * 1024 * 1024, favorites: 200 });
