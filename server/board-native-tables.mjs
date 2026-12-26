import { normalizeNativeTableTextFormats } from './board-native-rich-text.mjs';
import { normalizeTableFieldArchive } from './table-field-data.mjs';
import { identifier, invalid, requireRecord } from './validation.mjs';

const tableKeys = new Set(['objectId', 'fields', 'rowLayout', 'format']);

/** Ce que les tableaux d’une sélection gardent hors de leur texte : types de colonnes, lignes et mises en forme de cellules. */
export function normalizeNativeTables(input, objects) {
  if (!Array.isArray(input) || !input.length || input.length > objects.length) throw invalid('Les tableaux de la sélection sont invalides.');
  const entries = Array.from(input, value => {
    const entry = requireRecord(value);
    if (Object.keys(entry).some(key => !tableKeys.has(key))) throw invalid('Un tableau de la sélection est invalide.');
    return { ...entry, objectId: identifier(entry.objectId) };
  });
  const layouts = tableLayouts(entries, objects);
  const formats = new Map(normalizeNativeTableTextFormats(
    entries.flatMap(({ objectId, format }) => format === undefined ? [] : [{ objectId, format }]), objects, layouts,
  ).map(({ objectId, format }) => [objectId, format]));
  return layouts.map(layout => formats.has(layout.objectId) ? { ...layout, format: formats.get(layout.objectId) } : layout);
}

function tableLayouts(entries, objects) {
  try {
    return normalizeTableFieldArchive(entries.map(({ objectId, fields }) => ({ objectId, fields })), objects, undefined,
      entries.flatMap(({ objectId, rowLayout }) => rowLayout === undefined ? [] : [{ objectId, rowLayout }]));
  } catch (error) {
    throw invalid(error.spoken ?? error.message);
  }
}
