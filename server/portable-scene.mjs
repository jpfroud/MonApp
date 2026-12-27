import { normalizeImportedObjects } from './board-batch-import-plan.mjs';
import { normalizeNativeGridAreas } from './board-native-grid-areas.mjs';
import { normalizeNativeRichTextFormats, normalizeNativeTableTextFormats } from './board-native-rich-text.mjs';
import { carriedTagColors } from './board-tag-rules.mjs';
import { boardTagsInput } from './board-tags.mjs';
import { validateCardDependencyArchive } from './card-dependencies.mjs';
import { validateCardMirrorArchive } from './card-mirrors.mjs';
import { validateFrameHierarchyArchive } from './frame-hierarchy.mjs';
import { normalizeMindMapArchive } from './mind-map.mjs';
import { validatePrototypeArchive } from './prototype-targets.mjs';
import { normalizeTableFieldArchive } from './table-field-data.mjs';
import { isTextBackgroundColor } from './text-background.mjs';
import { invalid, RequestError, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

/**
 * Un contenu détaché de son tableau : les mêmes bornes à l’enregistrement et à la pose. Au-delà de 8 Mio, la connexion d’un
 * tableau est coupée à l’ouverture : un contenu reste en dessous, avec de la marge.
 */
export const portableSceneLimits = Object.freeze({ objects: 200, bytes: 6 * 1024 * 1024 });

const sceneFields = new Set(['objects', 'textFormats', 'gridAreas', 'tableFields', 'tableFormulas', 'tableRowLayouts', 'tableTextFormats', 'stickyTags', 'textBackgrounds']);

/** Fonds de texte d’une scène : un par texte présent, de couleur connue. */
export function textBackgroundList(value, objects) {
  const texts = new Set(objects.flatMap(({ id, type }) => type === 'text' ? [id] : []));
  if (!Array.isArray(value)) throw invalid('Les fonds de texte de ce contenu sont invalides.');
  return value.map(entry => {
    const { objectId, color, ...rest } = requireRecord(entry);
    // Chaque texte n’a qu’un fond.
    if (Object.keys(rest).length || !texts.delete(objectId) || !isTextBackgroundColor(color)) throw invalid('Les fonds de texte de ce contenu sont invalides.');
    return { objectId, color };
  });
}

/** Vérifie une scène comme une archive de tableau. Elle se suffit : aucun objet n’y dépend d’un objet absent. */
export function portableScene(input) {
  const scene = requireRecord(input);
  if (Object.keys(scene).some(field => !sceneFields.has(field))) throw invalid('Ce contenu est invalide.');
  if (!Array.isArray(scene.objects) || !scene.objects.length) throw invalid('Un contenu réunit au moins un objet.');
  if (scene.objects.length > portableSceneLimits.objects) {
    throw new RequestError(413, 'library_item_too_large', phrase('Un contenu réunit jusqu’à {max} objets.', { max: portableSceneLimits.objects }));
  }
  const portable = normalizeImportedObjects(scene.objects);
  if (portable.some(object => object.type === 'video' || object.gridArea !== undefined)) {
    throw invalid('Ce contenu dépend de son tableau et ne peut pas en sortir.');
  }
  const ids = new Set(portable.map(object => object.id));
  if (portable.some(({ fromId, toId }) => fromId && !ids.has(fromId) || toId && !ids.has(toId))) {
    throw invalid('Une liaison de ce contenu désigne un objet absent.');
  }
  const objects = normalizeMindMapArchive(portable);
  validateCardDependencyArchive(objects);
  validateCardMirrorArchive(objects);
  validateFrameHierarchyArchive(objects);
  validatePrototypeArchive(objects, { allowMissingBranches: false });
  let tableFields;
  try { tableFields = normalizeTableFieldArchive(scene.tableFields, objects, scene.tableFormulas, scene.tableRowLayouts); }
  catch (error) { throw invalid(error.spoken ?? error.message); }
  return {
    objects,
    textFormats: normalizeNativeRichTextFormats(scene.textFormats ?? [], objects, { shapeLabels: true }),
    gridAreas: scene.gridAreas === undefined ? [] : normalizeNativeGridAreas(scene.gridAreas, objects),
    tableFields: tableFields ?? [],
    tableTextFormats: normalizeNativeTableTextFormats(scene.tableTextFormats ?? [], objects, tableFields),
    // Les couleurs des étiquettes que ces objets portent, et aucune autre étiquette de leur tableau.
    stickyTags: scene.stickyTags === undefined ? [] : carriedTagColors(boardTagsInput(scene.stickyTags), objects),
    textBackgrounds: scene.textBackgrounds === undefined ? [] : textBackgroundList(scene.textBackgrounds, objects),
  };
}
