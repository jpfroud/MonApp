import { useState } from 'react';

/** Nom de la sélection pour les menus ouverts dessus : un objet supprimé qui en sort ne les ferme pas, en choisir une autre si. */
export function useSelectionName(selectedIds: readonly string[], exists: (id: string) => boolean) {
  const [known, setKnown] = useState({ ids: selectedIds, name: 0 });
  if (known.ids === selectedIds) return known.name;
  const before = new Set(known.ids), after = new Set(selectedIds);
  const reduced = after.size > 0 && selectedIds.every(id => before.has(id)) && known.ids.every(id => after.has(id) || !exists(id));
  const next = { ids: selectedIds, name: reduced ? known.name : known.name + 1 };
  setKnown(next);
  return next.name;
}
