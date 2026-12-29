import { shownFigure } from '../server/drawing-looks.mjs';
import { normalizeEditableLabelFormat, type BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { frameAppearance, frameBox, frameTitleBox, frameTitleInside, frameTitleText } from '../server/frame-appearance.mjs';
import {
  editableBoardPresentationPptxLimits as limits,
  type EditableBoardPresentationParagraph,
  type EditableBoardPresentationShape,
  type EditableBoardPresentationSlide,
} from './board-pptx.ts';
import { automaticPassageInk, hasAutomaticInk, objectBodyFill, orderObjects, overlaidColor, paintedAreas, paperUnder, textStyle } from './canvas-object-style.ts';
import { preloadRichCanvasFonts, shapeLabelFontSize, stickyLabelFontSize } from './board-rich-text-canvas.ts';
import { normalizeBoardRichTextLines, projectBoardRichTextLine, projectBoardRichTextList, type BoardRichTextLineBase } from './board-rich-text-layout.ts';
import { centersShapeLabel, shapeLabelArea, shapeLabelInset } from './shape-geometry.ts';
import { stickyTextBox } from './sticky-text-layout.ts';
import { roundedSticky, stickyBorderEnabled, stickyBorderInk } from './sticky-appearance.ts';
import { writesRightToLeft } from './bidi.ts';
import { stickyTagBadge, stickyTagBadgeStyle, stickyTagChips } from './sticky-tag-badge.ts';
import { normalizeObjectLink } from '../server/object-link.mjs';
import type { TagColors } from './board-tags.ts';
import { areaContentSelection } from './frame-layout.ts';
import { isMindMapNode } from './mind-map.ts';
import type { BoardPaper } from './board-background';
import type { BoardObject } from './model';
import { orderedPresentationFrames, type PresentationSequence } from './presentation-sequence.ts';
import { t } from './i18n/text.ts';

const forbiddenXmlText = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u;
const blankText = /^[\s\p{Default_Ignorable_Code_Point}]*$/u;
const titleLimit = 160;

type Refuse = (reason: string) => never;
/** `paperOf` : ce qui se voit sous un objet, le fond de la zone ou d’une colonne. */
type Slide = { x: number; y: number; w: number; h: number; paperOf: (object: BoardObject) => BoardPaper };
export type EditablePowerPointTextFormat = { objectId: string; format: BoardLabelTextFormat };

function validBounds({ x, y, w, h }: BoardObject) {
  return [x, y].every(Number.isFinite)
    && [w, h].every(side => Number.isFinite(side) && side > 0 && side <= limits.maxFrameSide);
}

function normalizedColor(value: string, refuse: Refuse): string | null {
  let color = value.toLowerCase();
  if (color === 'transparent') return null;
  if (/^#[0-9a-f]{3,4}$/u.test(color)) color = '#' + Array.from(color.slice(1), digit => digit.repeat(2)).join('');
  if (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/u.test(color)) {
    if (color.length === 9 && color.endsWith('00')) return null;
    return color.length === 9 && color.endsWith('ff') ? color.slice(0, 7) : color;
  }
  return refuse(t('une couleur ou une transparence n’est pas prise en charge.'));
}

function shapeKind(object: BoardObject, richLabels: boolean, refuse: Refuse): EditableBoardPresentationShape['kind'] {
  if (object.type === 'text') return 'text';
  if (richLabels && object.type === 'sticky') return roundedSticky(object) ? 'ellipse' : 'rect';
  if (object.type === 'rect' || object.type === 'ellipse') {
    const shape = shownFigure(object) ?? object.shape ?? (object.type === 'ellipse' ? 'ellipse' : 'rounded-rectangle');
    if (shape === 'rectangle') return 'rect';
    if (shape === 'ellipse' || shape === 'diamond' || shape === 'triangle') return shape;
  }
  return refuse(object.type === 'frame' ? t('une sous-zone est rattachée à cette zone.')
    : t('un objet rattaché n’est pas une forme compatible ni un texte natif.'));
}

function verifyObject(object: BoardObject, linkedCopyIds: ReadonlySet<string>, refuse: Refuse) {
  if (object.stickySketch?.length) refuse(t('un post-it dessiné exige un export de présentation en image.'));
  if (linkedCopyIds.has(object.id)) refuse(t('la zone contient une copie liée ou est elle-même une copie liée.'));
  if (isMindMapNode(object)) refuse(t('un nœud de carte mentale ne peut pas conserver ses relations.'));
  if (object.groupId != null) refuse(t('un objet est groupé.'));
  if ((object.rotation ?? 0) !== 0 || (object.opacity ?? 1) !== 1) refuse(t('une rotation ou une opacité n’est pas prise en charge.'));
  if (!validBounds(object) || !Number.isFinite(object.layer ?? 0)) refuse(t('un objet présente une géométrie invalide.'));
}

function* projectLabel(text: string, format: BoardLabelTextFormat | null, base: BoardRichTextLineBase,
  refuse: Refuse): Iterable<EditableBoardPresentationParagraph> {
  const source = normalizeBoardRichTextLines(text);
  const list = projectBoardRichTextList(source, format?.label);
  let start = 0;
  for (const line of source.split('\n')) {
    const end = start + line.length;
    const projected = projectBoardRichTextLine(source, format?.label, { start, end }, base, () => 0);
    if (!projected) return refuse(t('un format de texte est incompatible.'));
    yield {
      list: list.get(start),
      runs: projected.segments.map(segment => ({ text: source.slice(segment.start, segment.end), ...segment.style })),
    };
    start = end + 1;
  }
}

/** Un titre à l’intérieur fait partie de ce que la zone montre : il devient un texte de sa diapositive. */
function projectTitle(frame: BoardObject, slide: Slide, formats: ReadonlyMap<string, BoardLabelTextFormat> | undefined,
  refuse: Refuse): EditableBoardPresentationShape | undefined {
  const text = frameTitleText(frame.text);
  if (!frameTitleInside(frame) || frame.frameTitleHidden || blankText.test(text)) return undefined;
  const style = textStyle(frame);
  const textColor = normalizedColor(style.textColor, refuse);
  if (!textColor || textColor.length !== 7) return refuse(t('le style rend son titre invisible ou illisible.'));
  const box = frameTitleBox(frame, style.fontSize);
  const y = box.y - slide.y;
  const height = Math.min(box.height, slide.h - y);
  if (height <= 0 || box.width <= 0) return refuse(t('elle est trop petite pour son titre.'));
  const saved = formats?.get(frame.id);
  let format = null;
  if (saved && text === frame.text) {
    try { format = normalizeEditableLabelFormat(saved, text, { lists: true, links: true, highlights: true }); }
    catch { return refuse(t('le format de son titre est invalide.')); }
  }
  return { kind: 'text', x: box.x - slide.x, y, width: box.width, height, text, textColor, fontSize: style.fontSize,
    textAlign: style.textAlign, textInset: 0, paragraphs: () => projectLabel(text, format, { ...style, normalWeight: 550, textColor, automaticColor: automaticPassageInk(frame, textColor),
      automatic: hasAutomaticInk(frame) }, refuse) };
}

function projectShape(object: BoardObject, frame: Slide, linkedCopyIds: ReadonlySet<string>,
  formats: ReadonlyMap<string, BoardLabelTextFormat> | undefined, refuse: Refuse): EditableBoardPresentationShape {
  verifyObject(object, linkedCopyIds, refuse);
  const kind = shapeKind(object, formats !== undefined, refuse);
  const sticky = object.type === 'sticky';
  const supportsStyledProjection = formats !== undefined;
  const text = object.text ?? '';
  if (text.length > limits.textUnits || forbiddenXmlText.test(text)) refuse(t('un texte est trop long ou contient un caractère incompatible.'));

  if (!supportsStyledProjection && ((object.fontWeight ?? 'normal') !== 'normal' || (object.fontStyle ?? 'normal') !== 'normal')) {
    refuse(t('un style de texte n’est pas pris en charge.'));
  }

  const x = object.x - frame.x;
  const y = object.y - frame.y;
  const { w: width, h: height } = object;
  const fill = kind === 'text' ? null : normalizedColor(objectBodyFill(object), refuse);
  const strokeWidth = kind === 'text' || sticky && !stickyBorderEnabled(object) ? 0 : object.strokeWidth ?? (sticky ? 1 : 1.8);
  if (!Number.isFinite(strokeWidth) || strokeWidth < 0 || strokeWidth > 32) refuse(t('une épaisseur de contour est invalide.'));
  const stroke = strokeWidth === 0 ? null : normalizedColor(sticky ? stickyBorderInk(object) : object.stroke ?? object.color ?? '#8065e9', refuse);
  const border = stroke === null ? 0 : strokeWidth / 2;
  if (x < border || y < border || x + width + border > frame.w || y + height + border > frame.h) {
    refuse(t('un objet rattaché dépasse les limites de la zone.'));
  }
  if (fill === null && stroke === null && blankText.test(text)) refuse(t('un objet rattaché est invisible.'));

  const link = normalizeObjectLink(object.linkUrl);
  const shape: EditableBoardPresentationShape = {
    kind, x, y, width, height, ...(link && { link }),
    ...(kind !== 'text' && { fill, stroke, strokeWidth: stroke === null ? 0 : strokeWidth }),
  };
  if (!text) return shape;

  const paper = frame.paperOf(object);
  const style = textStyle(object, false, paper.surface);
  if (paper.ink && object.type === 'text' && hasAutomaticInk(object)) style.textColor = paper.ink;
  const textColor = normalizedColor(style.textColor, refuse);
  if (!textColor || textColor.length !== 7 || !Number.isFinite(style.fontSize) || style.fontSize <= 0
    || (style.textAlign !== 'left' && style.textAlign !== 'center' && style.textAlign !== 'right')) {
    return refuse(t('le style rend le texte invisible ou illisible.'));
  }
  const centered = centersShapeLabel(object);
  const placed = centered && { textAnchor: 'center' as const, textInset: shapeLabelInset(shapeLabelArea(object), object.type === 'text' ? 2 : 15) };
  const natural = !object.textAlign && writesRightToLeft(text) && { naturalAlign: true as const };
  const rawFormat = formats?.get(object.id);
  if (!supportsStyledProjection || (!rawFormat && !sticky && object.fontWeight !== 'bold' && object.fontStyle !== 'italic')) {
    return { ...shape, text, textColor, fontSize: style.fontSize, textAlign: style.textAlign, ...natural, ...placed };
  }

  let format = null;
  if (rawFormat !== undefined) {
    try { format = normalizeEditableLabelFormat(rawFormat, text, { lists: true, links: true, highlights: true }); }
    catch { return refuse(t('le format de texte est invalide.')); }
  }
  const fontSize = sticky ? stickyLabelFontSize(object, format ?? undefined) : shapeLabelFontSize(object, format ?? undefined);
  return {
    ...shape, text, textColor, fontSize, textAlign: style.textAlign, ...natural,
    ...(sticky && { textInset: stickyTextBox(object).padding, ...(object.fontSize === undefined && { automaticSize: true }) }),
    ...(sticky && { textAnchor: 'center' }), ...placed,
    paragraphs: () => projectLabel(text, format, { ...style, fontSize, normalWeight: 550, textColor, automaticColor: automaticPassageInk(object, textColor, paper),
      automatic: hasAutomaticInk(object) }, refuse),
  };
}

/** Étiquettes d’un post-it, à la place où le tableau les montre : elles suivent le post-it et ne comptent pas comme des objets de plus. */
function projectTags(object: BoardObject, slide: Slide, colors: TagColors | undefined): EditableBoardPresentationShape[] {
  const band = stickyTagBadge(object);
  if (!band) return [];
  const chips = stickyTagChips(object, colors)
    ?? [{ ...band, label: band.count ? `${band.label} ${band.count}` : band.label, fill: stickyTagBadgeStyle.fill, ink: stickyTagBadgeStyle.ink }];
  return chips.filter(({ label }) => !forbiddenXmlText.test(label)).map(({ x, y, w, h, label, fill, ink, scale }) => ({ kind: 'rect', caption: true,
    x: x - slide.x, y: y - slide.y, width: w, height: h, fill, stroke: null, strokeWidth: 0, text: label, textColor: ink, fontSize: stickyTagBadgeStyle.size * scale, automaticSize: true,
    textAlign: 'center', textInset: 0, textAnchor: 'center' }));
}

/** Une colonne de planificateur : son fond, puis son titre en texte modifiable. */
function projectColumn(column: BoardObject, slide: Slide, linkedCopyIds: ReadonlySet<string>,
  formats: ReadonlyMap<string, BoardLabelTextFormat> | undefined, refuse: Refuse): EditableBoardPresentationShape[] {
  const { fill, stroke, strokeWidth } = frameAppearance(column);
  const ground = projectShape({ ...column, type: 'rect', shape: 'rectangle', text: '', fill, stroke, strokeWidth }, slide, linkedCopyIds, formats, refuse);
  const title = projectTitle(column, slide, formats, refuse);
  return title ? [ground, { ...title, caption: true }] : [ground];
}

export function buildEditablePowerPointScene(
  objects: readonly BoardObject[],
  sequence: PresentationSequence | undefined,
  linkedCopyIds: ReadonlySet<string>,
  textFormats?: readonly EditablePowerPointTextFormat[],
  plannerColumnIds?: ReadonlySet<string>,
  gridIds?: ReadonlySet<string>,
  tagColors?: TagColors,
): EditableBoardPresentationSlide[] {
  const formats = textFormats && new Map(textFormats.map(({ objectId, format }) => [objectId, format]));
  if (formats && formats.size !== textFormats?.length) throw new Error(t('Un format de texte est présent plusieurs fois.'));
  // Presentation inherits a permissive root fallback for legacy dangling parents.
  const frames = orderedPresentationFrames(objects.filter(object => object.frameParentId == null), sequence);
  if (!frames.length) throw new Error(t('Aucune zone principale incluse dans la présentation à exporter.'));
  if (frames.length > limits.slides) throw new Error(t('Réduisez la présentation à {slides} zones pour l’export PowerPoint modifiable.', { slides: limits.slides }));

  // Une grille posée dans une zone ne lui est pas rattachée : elle se retrouve par sa place, et se dessine comme une colonne.
  const byId = new Map(objects.map(object => [object.id, object]));
  const laid = objects.map(object => gridIds?.has(object.id) && object.frameParentId == null ? { ...object, gridArea: { version: 1 as const, noteIds: [] } } : object);
  const drawnColumn = ({ id }: BoardObject) => Boolean(plannerColumnIds?.has(id) || gridIds?.has(id));

  let count = 0;
  return frames.map((frame, index) => {
    const fallbackTitle = t('Zone {number}', { number: index + 1 });
    const title = frame.text?.trim() || fallbackTitle;
    const label = forbiddenXmlText.test(title) || Array.from(title).length > titleLimit ? fallbackTitle : title;
    const refuse: Refuse = reason => {
      throw new Error(t('La zone « {label} » ne peut pas être exportée en PowerPoint modifiable : {reason}', { label, reason }));
    };
    if (label !== title) refuse(t('son titre est trop long ou contient un caractère incompatible.'));
    verifyObject(frame, linkedCopyIds, refuse);
    // Une diapositive a un fond plein : une couleur translucide prend celle que l’on voit sur du blanc.
    const fill = frame.fill === undefined ? null : normalizedColor(frame.fill, refuse);
    const background = fill === null ? '#ffffff' : overlaidColor(fill)!;
    const branch = areaContentSelection(laid, [frame.id]).map(({ id }) => byId.get(id)!);
    count += branch.length;
    if (count > limits.objects) refuse(t('la présentation dépasse {objects} objets, zones comprises.', { objects: limits.objects }));
    if (new Set(branch.map(object => object.id)).size !== branch.length) refuse(t('la hiérarchie de la zone est invalide.'));
    const areas = paintedAreas(branch.filter(object => object.id === frame.id || drawnColumn(object)));
    const slide = { ...frameBox(frame), paperOf: (object: BoardObject) => paperUnder(object, areas, { surface: '#ffffff' }) };
    // Un texte refermé vide ne se voit pas sur le tableau : il ne manque à personne.
    const shapes = orderObjects(branch.filter(object => object.id !== frame.id && !(object.type === 'text' && blankText.test(object.text ?? ''))))
      .flatMap(object => drawnColumn(object) ? projectColumn(object, slide, linkedCopyIds, formats, refuse)
        : [projectShape(object, slide, linkedCopyIds, formats, refuse), ...projectTags(object, slide, tagColors)]);
    const heading = projectTitle(frame, slide, formats, refuse);
    return { title, width: slide.w, height: slide.h, ...(background !== '#ffffff' && { background }), ...(heading && { heading }), shapes };
  });
}

export async function prepareEditablePowerPointScene(
  objects: readonly BoardObject[],
  sequence: PresentationSequence | undefined,
  linkedCopyIds: ReadonlySet<string>,
  textFormats?: readonly EditablePowerPointTextFormat[],
  plannerColumnIds?: ReadonlySet<string>,
  gridIds?: ReadonlySet<string>,
  tagColors?: TagColors,
) {
  if (textFormats?.length) await preloadRichCanvasFonts(new Map(textFormats.map(({ objectId, format }) => [objectId, format])));
  return buildEditablePowerPointScene(objects, sequence, linkedCopyIds, textFormats, plannerColumnIds, gridIds, tagColors);
}
