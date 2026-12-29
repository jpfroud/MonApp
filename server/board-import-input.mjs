/** Le corps d’un import de tableau, lu et vérifié là où il s’écrit : dans un poste (board-creations.mjs), jamais dans le fil principal. */
import { boardBackgroundInput } from './board-appearance.mjs';
import { normalizeImportedObjects } from './board-batch-import-plan.mjs';
import { boardDetailsInput } from './board-details.mjs';
import { nativeRichTextImportScene, normalizeNativeTextBackgrounds } from './board-native-rich-text.mjs';
import { normalizeTableFieldArchive } from './table-field-data.mjs';
import { boardTagsInput } from './board-tags.mjs';
import { presentationFramesInput } from './presentation-sequence.mjs';
import { timelineMilestoneList } from './timeline-milestones.mjs';
import { hiddenStepLimit } from './outline-covers.mjs';
import { identifier, invalid, nameText, requireRecord, RequestError } from './validation.mjs';

export function requireImportAccount(pins, userId) {
  if (pins?.length !== 1 || pins[0] !== userId) {
    throw new RequestError(403, 'board_import_account_changed', 'Le compte actif a changé. Rouvrez la bibliothèque pour importer.');
  }
}
function declared(support, richArchive, refusal) {
  if (!support) return false;
  if (!richArchive || support.length !== 1 || support[0] !== '1') throw invalid(refusal);
  return true;
}
export const nativeArchiveShapeLabels = (support, richArchive) => declared(support, richArchive, 'Les libellés de forme enrichis exigent une archive native de version 2 ou 3.');
export const nativeArchiveCellFormats = (support, richArchive) => declared(support, richArchive, 'Les formats enrichis des cellules exigent une archive native de version 2 ou 3.');

/** Étapes masquées de l’archive : chacune désigne un objet qu’elle contient. */
export function hiddenStepList(value, objects) {
  const known = new Set(objects.map(({ id }) => id));
  if (!Array.isArray(value) || value.length > hiddenStepLimit || new Set(value).size !== value.length || !value.every(id => known.has(id))) {
    throw invalid('Les étapes masquées de l’archive sont invalides.');
  }
  return value;
}

/** `headers` : ce que la page déclare — compte (`account`), libellés de forme (`shapeLabels`), formats de cellules (`cellFormats`). */
export function boardImportInput(bytes, userId, headers) {
  let input;
  try { input = requireRecord(JSON.parse(Buffer.from(bytes).toString('utf8'))); } catch { throw invalid('Données JSON invalides.'); }
  const richScene = nativeRichTextImportScene(input);
  const rich = Boolean(richScene);
  const shapeLabels = nativeArchiveShapeLabels(headers.shapeLabels, rich);
  const cellFormats = nativeArchiveCellFormats(headers.cellFormats, rich);
  const scene = richScene ?? input;
  const { name, importId } = input;
  const { objects, presentationSequence, background, timelineMilestones } = scene;
  const requestId = importId === undefined ? undefined : identifier(importId);
  if (requestId || richScene) requireImportAccount(headers.account, userId);
  if (richScene && Object.hasOwn(richScene, 'tableTextFormats') && !cellFormats) {
    throw invalid('Confirmez la prise en charge des formats enrichis des cellules pour importer cette archive.');
  }
  const details = boardDetailsInput(scene);
  const normalized = normalizeImportedObjects(objects);
  let tableFields;
  try { tableFields = normalizeTableFieldArchive(scene.tableFields, normalized, scene.tableFormulas, scene.tableRowLayouts); }
  catch (error) { throw invalid(error.spoken ?? error.message); }
  const frames = presentationSequence === undefined ? undefined : presentationFramesInput(presentationSequence);
  return { requestId, name: nameText(name, 'Le nom du tableau', 120), objects: normalized, options: {
    details, presentationSequence: frames, background: background === undefined ? undefined : boardBackgroundInput(background),
    ...(timelineMilestones !== undefined && { timelineMilestones: timelineMilestoneList(timelineMilestones) }),
    ...(tableFields && { tableFields }),
    ...(richScene && { textFormats: richScene.textFormats }),
    ...(richScene && Object.hasOwn(richScene, 'tableTextFormats') && { tableTextFormats: richScene.tableTextFormats }),
    ...(shapeLabels && { shapeLabels }),
    ...(input.version === 3 && { gridAreas: scene.gridAreas }),
    ...(richScene?.hiddenSteps !== undefined && { hiddenSteps: hiddenStepList(richScene.hiddenSteps, normalized) }),
    ...(scene.stickyTags !== undefined && { stickyTags: boardTagsInput(scene.stickyTags) }),
    ...(richScene?.textBackgrounds !== undefined && { textBackgrounds: normalizeNativeTextBackgrounds(richScene.textBackgrounds, normalized) }),
  } };
}
