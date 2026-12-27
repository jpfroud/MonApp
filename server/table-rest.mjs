/**
 * Ce qu’un tableau de cellules montre tant que personne n’a choisi ses réglages. Annuler un premier choix écrit cette valeur en clair
 * (`src/resting-style.ts`) : le tableau est pourtant le même qu’avant.
 */
const resting = { fontSize: 15, fontWeight: 'normal', fontStyle: 'normal', textColor: '#29263d', textAlign: 'left', fill: '#ffffff', stroke: '#d7d9e9',
  strokeWidth: 1.8, opacity: 1, rotation: 0, layer: 0, locked: false, turned: false };

/** Le tableau sans les réglages qui ne changent rien à ce qu’il montre. */
export function withoutRestingFields(table) {
  return Object.fromEntries(Object.entries(table).filter(([key, value]) => value !== null && value !== resting[key] && !(Array.isArray(value) && !value.length)));
}
