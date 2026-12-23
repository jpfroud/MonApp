/** Rayons des modèles, dans l’ordre d’affichage. La clé s’enregistre avec chaque modèle : ajouter seulement, ne pas renommer. */
export const templateCategories = Object.freeze([
  { id: 'meetings', name: 'Réunions' },
  { id: 'ideas', name: 'Idées et ateliers' },
  { id: 'planning', name: 'Organisation et suivi' },
  { id: 'strategy', name: 'Stratégie' },
  { id: 'research', name: 'Recherche et design' },
  { id: 'learning', name: 'Formation' },
  { id: 'other', name: 'Autres' },
]);
export const templateLimits = Object.freeze({ name: 80, description: 240, personal: 50, space: 200, spaceEach: 50, bytes: 100 * 1024 * 1024, favorites: 200 });
