import { normalizeEditableLabelFormat } from './board-rich-text.mjs';
import { figureShapes, shownFigure } from './drawing-looks.mjs';
import { isChosenTextSize } from './text-size.mjs';
import { newStickySide, stickyRectangleRatio } from './sticky-look.mjs';
import { boardObjectInput, identifier, invalid, isShapeKind, requireRecord } from './validation.mjs';

export function isConversionShapeType(type) {
  return type === 'rect' || type === 'ellipse';
}

/** Rectangle, rectangle arrondi ou ellipse : les seules formes que les versions précédentes savent convertir. */
export function isPlainShape(object) {
  if (!isConversionShapeType(object.type) || shownFigure(object)) return false;
  return object.shape == null || (object.type === 'ellipse' ? object.shape === 'ellipse'
    : object.shape === 'rectangle' || object.shape === 'rounded-rectangle');
}

/** `looks` : toutes les formes, quand la page et le serveur savent les convertir. */
export function isConvertibleBoardObject(object, looks = false) {
  if (!object || object.groupId || object.locked || object.rotationActive || object.fromId || object.toId
    || object.prototypeTargetId || object.prototypeBranch || object.prototypeControl) return false;
  if (object.type === 'text' || object.type === 'sticky') return true;
  if (!isConversionShapeType(object.type) || object.rotation || object.rotationActive || Object.hasOwn(object, 'mindMapParentId')) return false;
  return looks || isPlainShape(object);
}

/** Une forme qui en prend une autre reste une forme : ni son angle, ni son groupe, ni sa carte mentale n’y font obstacle. */
export function isReshapableBoardObject(object) {
  return Boolean(object) && isConversionShapeType(object.type) && !object.locked && !object.prototypeControl;
}

export function isShapeConversionSource(object) {
  return isConvertibleBoardObject(object) && (object.type === 'text' || object.type === 'sticky')
    && !object.rotation && !object.rotationActive;
}

export function paragraphNoteStyle(object) {
  if (!object.color) return {};
  return { ...(object.textColor === undefined && { textColor: object.color }),
    ...(object.fill === undefined && { fill: '#fff1a5' }) };
}

export function noteParagraphStyle(object) {
  // A note's legacy color is its background, while a paragraph would interpret it as ink.
  return { ...(object.color !== undefined && { color: null }),
    ...(object.tags !== undefined && { tags: [] }) };
}

export function shapeNoteStyle(object) {
  return {
    ...(object.type === 'ellipse' && object.shape === undefined && { shape: 'ellipse' }),
    ...(!isPlainShape(object) && object.shape !== undefined && { shape: null }), ...(object.figure !== undefined && { figure: null }),
    ...(object.textAlign === undefined && { textAlign: 'left' }),
    ...(object.color && object.stroke === undefined && { stroke: object.color }),
    ...(object.color && object.fill === undefined && { fill: '#fff1a5' }),
  };
}

export function shapeParagraphStyle(object) {
  // The legacy color describes a shape's outline. Preserve the label's own defaults on a bare paragraph.
  return {
    ...(object.color !== undefined && { color: null }),
    ...(object.fill !== undefined && { fill: null }),
    ...(object.stroke !== undefined && { stroke: null }),
    ...(object.strokeWidth !== undefined && { strokeWidth: null }),
    ...(object.shape !== undefined && { shape: null }), ...(object.figure !== undefined && { figure: null }),
    ...(object.textColor === undefined && { textColor: '#29263d' }),
    ...(object.fontSize === undefined && { fontSize: 17 }),
  };
}

export function formatAsShape(object, target, look) {
  const shape = look ?? { shape: target === 'ellipse' ? 'ellipse' : 'rectangle' };
  if (isConversionShapeType(object.type)) return { ...shape, ...(!shape.figure && object.figure !== undefined && { figure: null }) };
  if (object.type === 'text') {
    return { ...shape, ...(object.color !== undefined && { color: null }),
      ...(object.color && object.textColor === undefined && { textColor: object.color }) };
  }
  const width = object.strokeWidth ?? 1;
  return { ...shape, ...(object.fill === undefined && { fill: object.color ?? '#fff1a5' }),
    ...(object.color !== undefined && { color: null }),
    ...(object.stroke === undefined && { stroke: width > 1 ? '#534761' : '#25244614' }),
    ...(object.strokeWidth === undefined && { strokeWidth: width }),
    ...(object.textAlign === undefined && { textAlign: 'center' }),
    ...(object.tags !== undefined && { tags: [] }) };
}

const noteFormats = ['square', 'rectangle', 'round'];

/** Format choisi à l’arrivée : son petit côté est celui de l’objet, ou celui d’un post-it neuf quand l’objet est une bande mince. */
export function noteFormatStyle({ w, h }, format) {
  const side = Math.min(1e6 / stickyRectangleRatio, Math.max(16, Math.min(w, h), Math.min(newStickySide, Math.max(w, h))));
  return { shape: format === 'round' ? 'ellipse' : 'rounded-rectangle', w: format === 'rectangle' ? side * stickyRectangleRatio : side, h: side };
}

/** Ce qu’un post-it accepte de perdre en changeant de type ; sans cette liste, la conversion est refusée comme avant. */
const noteReleases = ['tags', 'reactions'];

/** Forme d’arrivée ; `null` quand on revient en arrière ou que l’on quitte les formes. */
function conversionLook(look, target) {
  if (look === null) return null;
  const { shape, figure } = requireRecord(look);
  if (Object.keys(look).length !== 1 + (figure !== undefined) || !isConversionShapeType(target) || !isShapeKind(shape)
    || figure !== undefined && (!Object.hasOwn(figureShapes, figure) || figureShapes[figure] !== shape)) {
    throw invalid('La forme demandée est invalide.');
  }
  return { shape, ...(figure !== undefined && { figure }) };
}

export const conversionBatchLimit = 200;

/** Plusieurs objets changent de type ensemble : tous, ou aucun. */
export function objectConversionBatchInput(value) {
  const { items } = requireRecord(value);
  if (Object.keys(value).length !== 1 || !Array.isArray(items) || !items.length || items.length > conversionBatchLimit) {
    throw invalid('La commande de conversion est invalide.');
  }
  const inputs = items.map(objectConversionInput);
  if (new Set(inputs.map(({ requestId }) => requestId)).size !== inputs.length || new Set(inputs.map(({ currentObject }) => currentObject.id)).size !== inputs.length
    || inputs.some(({ draftScope, look }) => draftScope !== inputs[0].draftScope || look === undefined)) {
    throw invalid('La commande de conversion est invalide.');
  }
  return inputs;
}

export function objectConversionInput(value) {
  const { requestId, draftScope, observedRevision, currentObject, currentFormat, target, previousId, releases, look, textSize, noteFormat } = requireRecord(value);
  if (Object.keys(value).length !== 6 + (previousId !== undefined) + (releases !== undefined) + (look !== undefined) + (textSize !== undefined) + (noteFormat !== undefined)
    || releases !== undefined && (!Array.isArray(releases) || !releases.length || new Set(releases).size !== releases.length
      || !releases.every(release => noteReleases.includes(release)))
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0 || previousId === requestId) {
    throw invalid('La commande de conversion est invalide.');
  }
  const object = boardObjectInput(currentObject);
  const permitted = object.type === 'sticky' ? target === 'text' || isConversionShapeType(target)
    : object.type === 'text' ? target === 'sticky' || isConversionShapeType(target)
      : isConversionShapeType(object.type) && (target === 'sticky' || target === 'text'
        || target === object.type && look !== undefined && (look !== null || previousId !== undefined));
  if (!permitted) throw invalid('Ce changement de type est invalide.');
  // Taille « Auto » d’un post-it telle qu’elle se voit : l’objet d’arrivée la garde en nombre.
  if (textSize !== undefined && (object.type !== 'sticky' || object.fontSize !== undefined || previousId !== undefined || !isChosenTextSize(textSize))) {
    throw invalid('La taille du texte est invalide.');
  }
  if (noteFormat !== undefined && (target !== 'sticky' || previousId !== undefined || !noteFormats.includes(noteFormat))) {
    throw invalid('Le format du post-it est invalide.');
  }
  const format = normalizeEditableLabelFormat(currentFormat, object.text ?? null, { lists: true, links: true, highlights: true });
  return { requestId: identifier(requestId), draftScope: identifier(draftScope), observedRevision, currentObject: object, currentFormat: format, target,
    ...(previousId !== undefined && { previousId: identifier(previousId) }), ...(releases !== undefined && { releases }),
    ...(look !== undefined && { look: conversionLook(look, target) }), ...(textSize !== undefined && { textSize }), ...(noteFormat !== undefined && { noteFormat }) };
}
