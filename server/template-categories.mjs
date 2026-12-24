/** Rayons des modèles, dans l’ordre d’affichage ; leurs noms sont dans src/templates/template-data.ts. La clé s’enregistre avec chaque modèle : ajouter seulement, ne pas renommer. */
export const templateCategories = Object.freeze([
  { id: 'meetings' },
  { id: 'ideas' },
  { id: 'planning' },
  { id: 'strategy' },
  { id: 'research' },
  { id: 'learning' },
  { id: 'other' },
]);
export const templateLimits = Object.freeze({ name: 80, description: 240, personal: 50, space: 200, spaceEach: 50, bytes: 100 * 1024 * 1024, favorites: 200 });
