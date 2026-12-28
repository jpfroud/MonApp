import { boardRichTextLimits, isEditableRichTextLabelType, normalizeEditableLabelFormat } from './board-rich-text.mjs';
import { normalizeTableRichCellFormats } from './board-rich-table-cells.mjs';
import { isTextBackgroundColor } from './text-background.mjs';
import { identifier, invalid, requireRecord } from './validation.mjs';

const archiveFormat = 'canevif-board';
const envelopeKeys = ['format', 'version', 'name', 'scene', 'importId'];
const sceneKeys = ['objects', 'textFormats', 'revision', 'description', 'status', 'background',
  'presentationSequence', 'timelineMilestones', 'tableFields', 'tableFormulas', 'tableRowLayouts', 'tableTextFormats', 'stickyTags', 'hiddenSteps', 'textBackgrounds'];

export function nativeRichTextImportScene(input) {
  const gridVersion = input.version === 3;
  const richMarker = input.version === 2 || gridVersion || (input.format === archiveFormat && input.version !== 1)
    || ['scene', 'textFormats', 'tableTextFormats', 'gridAreas', 'archiveVersion'].some(key => Object.hasOwn(input, key));
  if (!richMarker) return undefined;
  if (input.format !== archiveFormat || (input.version !== 2 && !gridVersion) || Object.keys(input).some(key => !envelopeKeys.includes(key))) {
    throw invalid('L’enveloppe de l’archive native est invalide.');
  }
  const scene = requireRecord(input.scene);
  if (!Object.hasOwn(scene, 'objects') || !Object.hasOwn(scene, 'textFormats')
    || Object.hasOwn(scene, 'gridAreas') !== gridVersion
    || Object.keys(scene).some(key => !sceneKeys.includes(key) && !(gridVersion && key === 'gridAreas'))
    || (Object.hasOwn(scene, 'revision') && (!Number.isSafeInteger(scene.revision) || scene.revision < 0))) {
    throw invalid('La scène de l’archive native est invalide.');
  }
  return scene;
}

export function normalizeNativeRichTextFormats(input, objects, { shapeLabels = false } = {}) {
  if (!Array.isArray(input) || input.length > objects.length) throw invalid('Les formats de l’archive native sont invalides.');
  if (!input.length) return [];
  const byId = new Map(objects.map(object => [object.id, object]));
  const seen = new Set();
  const formats = input.map(value => {
    const entry = requireRecord(value);
    if (Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'objectId') || !Object.hasOwn(entry, 'format')) {
      throw invalid('Une mise en forme de l’archive native est invalide.');
    }
    const objectId = identifier(entry.objectId);
    const object = byId.get(objectId);
    if (seen.has(objectId) || !object || !isEditableRichTextLabelType(object.type, shapeLabels)) {
      throw invalid('Une mise en forme doit désigner un unique libellé compatible présent dans l’archive.');
    }
    seen.add(objectId);
    const format = normalizeEditableLabelFormat(entry.format, object.text ?? null, { lists: true, links: true, highlights: true });
    if (format === null) throw invalid('Omettez les libellés sans mise en forme du tableau des formats.');
    return { objectId, format };
  });
  return formats.sort((first, second) => first.objectId < second.objectId ? -1 : 1);
}

export function normalizeNativeTableTextFormats(input, objects, tableFields) {
  if (!Array.isArray(input) || input.length > objects.length) throw invalid('Les formats de cellule de l’archive sont invalides.');
  if (!input.length) return [];
  const tables = new Map(objects.filter(object => object.type === 'table').map(object => [object.id, object]));
  const layouts = new Map(tableFields?.map(layout => [layout.objectId, layout]));
  const seen = new Set();
  const formats = input.map(value => {
    const entry = requireRecord(value);
    if (Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'objectId') || !Object.hasOwn(entry, 'format')) {
      throw invalid('Un format de cellule de l’archive est invalide.');
    }
    const objectId = identifier(entry.objectId);
    const table = tables.get(objectId);
    const layout = layouts.get(objectId);
    if (!table || !layout?.fields || !layout.rowLayout || seen.has(objectId)) {
      throw invalid('Chaque groupe de formats doit désigner une grille typée distincte avec des identifiants de lignes.');
    }
    seen.add(objectId);
    const { version, cells, ...rest } = requireRecord(entry.format);
    if (version !== 1 || Object.keys(rest).length || !Array.isArray(cells) || !cells.length || cells.length > boardRichTextLimits.cells) {
      throw invalid('Le format des cellules doit contenir au moins une cellule textuelle décorée.');
    }
    const format = normalizeTableRichCellFormats(Array.from(cells, requireRecord), table.text, layout.fields, layout.rowLayout);
    return { objectId, format };
  });
  return formats.sort((first, second) => first.objectId < second.objectId ? -1 : 1);
}

/** Fonds de texte d’un contenu détaché de son tableau : chaque texte n’en a qu’un. */
export function normalizeNativeTextBackgrounds(value, objects) {
  const texts = new Set(objects.flatMap(({ id, type }) => type === 'text' ? [id] : []));
  if (!Array.isArray(value)) throw invalid('Les fonds de texte de ce contenu sont invalides.');
  return value.map(entry => {
    const { objectId, color, ...rest } = requireRecord(entry);
    if (Object.keys(rest).length || !texts.delete(objectId) || !isTextBackgroundColor(color)) throw invalid('Les fonds de texte de ce contenu sont invalides.');
    return { objectId, color };
  });
}
