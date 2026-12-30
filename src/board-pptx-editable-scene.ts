import { shownFigure } from '../server/drawing-looks.mjs';
import { normalizeEditableLabelFormat, type BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { frameAppearance, frameBox, frameTitleBox, frameTitleInside, frameTitleText } from '../server/frame-appearance.mjs';
import {
  editableBoardPresentationPptxLimits as limits,
  type EditableBoardPresentationParagraph,
  type EditableBoardPresentationShape,
  type EditableBoardPresentationSlide,
  type EditableBoardPresentationTable,
  type EditableBoardPresentationItem,
} from './board-pptx.ts';
import { automaticPassageInk, hasAutomaticInk, inkOnFill, objectBodyFill, orderObjects, overlaidColor, paintedAreas, paperUnder, textStyle } from './canvas-object-style.ts';
import { preloadRichCanvasFonts, shapeLabelFontSize, stickyLabelFontSize } from './board-rich-text-canvas.ts';
import { normalizeBoardRichTextLines, projectBoardRichTextLine, projectBoardRichTextList, type BoardRichTextLineBase } from './board-rich-text-layout.ts';
import { centersShapeLabel, shapeLabelArea, shapeLabelInset } from './shape-geometry.ts';
import { stickyTextBox } from './sticky-text-layout.ts';
import { roundedSticky, stickyBorderEnabled, stickyBorderInk } from './sticky-appearance.ts';
import { writesRightToLeft } from './bidi.ts';
import { stickyTagBadgeStyle, stickyTagChips } from './sticky-tag-badge.ts';
import { normalizeObjectLink } from '../server/object-link.mjs';
import type { TagColors } from './board-tags.ts';
import { areaContentSelection } from './frame-layout.ts';
import { deriveMindMapBranches, isMindMapNode } from './mind-map.ts';
import { frameTitleLine } from './frame-title-line.ts';
import { dynamicStyleOf, shownTableName } from './dynamic-table/dynamic-table.ts';
import { cellLinkInk, cellLinks } from './table-cells/table-cell-links.ts';
import { shownWords, withWrittenLinks, type TableWords } from './table-cells/table-words.ts';
import { layoutTable } from './table-style.ts';
import type { BoardPaper } from './board-background';
import type { BoardObject } from './model';
import { orderedPresentationFrames, type PresentationSequence } from './presentation-sequence.ts';
import { isConnectionLine } from './connection-line.ts';
import { projectDrawing, projectLine, projectPicture, projectSketch, turnItems, type PptxMedia } from './pptx-media.ts';
import { canHoldTurn, rotatedShapeBounds, shapeRotationDegrees } from '../server/shape-rotation.mjs';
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
    if (shape === 'rounded-rectangle') return 'rounded';
    if (shape === 'ellipse' || shape === 'diamond' || shape === 'triangle') return shape;
  }
  return refuse(object.type === 'frame' ? t('une sous-zone est rattachée à cette zone.')
    : t('un objet rattaché n’est pas une forme compatible ni un texte natif.'));
}

function verifyObject(object: BoardObject, linkedCopyIds: ReadonlySet<string>, refuse: Refuse) {
  if (linkedCopyIds.has(object.id)) refuse(t('la zone contient une copie liée ou est elle-même une copie liée.'));
  if ((object.opacity ?? 1) !== 1) refuse(t('un objet est à demi transparent.'));
  if (shapeRotationDegrees(object) && !canHoldTurn(object)) refuse(t('un objet présente une géométrie invalide.'));
  if (!validBounds(object) || !Number.isFinite(object.layer ?? 0)) refuse(t('un objet présente une géométrie invalide.'));
}

/** Un objet tourné compte pour la place qu’il prend une fois tourné. */
function verifyPlace(object: BoardObject, slide: Slide, border: number, refuse: Refuse) {
  const { x, y, w, h } = rotatedShapeBounds(object);
  const [left, top] = [x - slide.x, y - slide.y];
  if (left < border || top < border || left + w + border > slide.w || top + h + border > slide.h) refuse(t('un objet rattaché dépasse les limites de la zone.'));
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
  verifyPlace(object, frame, border, refuse);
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
  const chips = stickyTagChips(object, colors) ?? [];
  return chips.filter(({ label }) => !forbiddenXmlText.test(label)).map(({ x, y, w, h, label, fill, ink, scale }) => ({ kind: 'rect', caption: true,
    x: x - slide.x, y: y - slide.y, width: w, height: h, fill, stroke: null, strokeWidth: 0, text: label, textColor: ink, fontSize: stickyTagBadgeStyle.size * scale, automaticSize: true,
    textAlign: 'center', textInset: 0, textAnchor: 'center' }));
}

/** Un tableau de cellules : chaque case montrée garde son texte, ses mots mis en forme, son fond et ses fusions. */
function projectTable(object: BoardObject, slide: Slide, linkedCopyIds: ReadonlySet<string>, words: TableWords | undefined, refuse: Refuse): [EditableBoardPresentationTable] {
  verifyObject(object, linkedCopyIds, refuse);
  const [x, y] = [object.x - slide.x, object.y - slide.y];
  const strokeWidth = object.strokeWidth ?? 1.8;
  if (!Number.isFinite(strokeWidth) || strokeWidth < 0 || strokeWidth > 32) refuse(t('une épaisseur de contour est invalide.'));
  if (x < 0 || y < 0 || x + object.w > slide.w || y + object.h > slide.h) refuse(t('un objet rattaché dépasse les limites de la zone.'));
  const paper = slide.paperOf(object).surface;
  const layout = layoutTable(object, { x: object.x, y: object.y, width: object.w, height: object.h }, paper);
  /** Rangs montrés : une ligne ou une colonne masquée ne part pas. */
  const ranks = (hidden: ReadonlySet<number>, sizes: readonly number[]) => sizes.flatMap((_, rank) => hidden.has(rank) ? [] : [rank]);
  const [rows, columns] = [ranks(layout.hidden.rows, layout.heights), ranks(layout.hidden.columns, layout.widths)];
  const within = (shown: readonly number[], start: number, count: number) => shown.filter(rank => rank >= start && rank < start + count);
  const link = normalizeObjectLink(object.linkUrl);
  return [{
    kind: 'table', x, y, width: object.w, height: object.h, ...(link && { link }),
    fill: normalizedColor(objectBodyFill(object), refuse), stroke: normalizedColor(object.stroke ?? '#d7d9e9', refuse), strokeWidth,
    columnWidths: columns.map(rank => layout.widths[rank]), rowHeights: rows.map(rank => layout.heights[rank]),
    cells: layout.cells.map(cell => {
      const across = within(columns, cell.column, cell.columns), down = within(rows, cell.row, cell.rows);
      const { look, text, shown } = cell;
      if (text.length > limits.textUnits || forbiddenXmlText.test(text)) refuse(t('un texte est trop long ou contient un caractère incompatible.'));
      const place = { row: rows.indexOf(down[0]), column: columns.indexOf(across[0]), rows: down.length, columns: across.length, textInset: cell.padding, fontSize: cell.font,
        fill: cell.fill ? normalizedColor(cell.fill, refuse) : null };
      if (blankText.test(shown)) return place;
      const textColor = normalizedColor(look.color ?? '#242638', refuse);
      if (!textColor || textColor.length !== 7) return refuse(t('le style rend le texte invisible ou illisible.'));
      // Une valeur montrée autrement qu’écrite, une date par exemple, n’a ni mots mis en forme ni adresse.
      const found = text === shown ? shownWords(words, cell) ?? (cellLinks(text).length ? withWrittenLinks(text, { version: 1, label: { basis: text } }) : undefined) : undefined;
      const base = { fontSize: cell.font, fontWeight: look.weight, fontStyle: look.italic ? 'italic' as const : 'normal' as const, underline: look.underline, strikethrough: look.strikethrough, family: look.family };
      return { ...place, text: shown, textColor, fontSize: cell.font, automaticSize: true as const, textAlign: look.align, ...(look.natural && { naturalAlign: true as const }),
        paragraphs: () => projectCell(shown, found ?? null, base, textColor) };
    }),
  }];
}

type CellBase = { fontSize: number; fontWeight: number; fontStyle: 'normal' | 'italic'; underline: boolean; strikethrough: boolean; family?: 'sans' | 'serif' | 'mono' };
function* projectCell(text: string, format: BoardLabelTextFormat | null, base: CellBase, textColor: string): Iterable<EditableBoardPresentationParagraph> {
  let start = 0;
  for (const line of normalizeBoardRichTextLines(text).split('\n')) {
    const end = start + line.length;
    const runs: Array<EditableBoardPresentationParagraph['runs'][number]> = [];
    const add = (from: number, to: number, run?: Partial<NonNullable<BoardLabelTextFormat['label']['runs']>[number]>) => {
      if (from >= to) return;
      runs.push({ text: text.slice(from, to), fontSize: base.fontSize, fontWeight: run?.bold === undefined ? base.fontWeight : run.bold ? 700 : 400,
        fontStyle: run?.italic === undefined ? base.fontStyle : run.italic ? 'italic' : 'normal', underline: run?.underline ?? (run?.link ? true : base.underline),
        strikethrough: run?.strikethrough ?? base.strikethrough, color: run?.color ?? (run?.link ? cellLinkInk : textColor),
        ...((run?.family ?? base.family) && { family: run?.family ?? base.family }), ...(run?.link && { link: run.link }) });
    };
    let at = start;
    for (const run of format?.label.runs ?? []) {
      const from = Math.max(run.start, start), to = Math.min(run.end, end);
      if (from >= to) continue;
      add(at, from);
      add(from, to, run);
      at = to;
    }
    add(at, end);
    yield { runs };
    start = end + 1;
  }
}

/** Nom d’un tableau dynamique, au-dessus de lui comme à l’écran ; hors de la diapositive, il ne tient pas. */
function projectTableName(object: BoardObject, slide: Slide): EditableBoardPresentationShape[] {
  const dynamic = dynamicStyleOf(object);
  const height = 24, y = object.y - slide.y - height - 6;
  if (!dynamic?.name || y < 0) return [];
  const { surface, ink } = slide.paperOf(object);
  const text = frameTitleLine(shownTableName(dynamic), object.w, 16, value => value.length * 9);
  if (!text || forbiddenXmlText.test(text)) return [];
  return [{ kind: 'text', caption: true, x: object.x - slide.x, y, width: object.w, height, text, textColor: ink ?? inkOnFill(surface), fontSize: 16, automaticSize: true, textAlign: 'left', textInset: 0,
    paragraphs: () => [{ runs: [{ text, fontSize: 16, fontWeight: 700, fontStyle: 'normal', underline: false, strikethrough: false, color: ink ?? inkOnFill(surface) }] }] }];
}

/** Une colonne de planificateur : son fond, puis son titre en texte modifiable. */
function projectColumn(column: BoardObject, slide: Slide, linkedCopyIds: ReadonlySet<string>,
  formats: ReadonlyMap<string, BoardLabelTextFormat> | undefined, refuse: Refuse): EditableBoardPresentationShape[] {
  const { fill, stroke, strokeWidth, linePattern } = frameAppearance(column);
  const shape = projectShape({ ...column, type: 'rect', shape: 'rectangle', text: '', fill, stroke, strokeWidth }, slide, linkedCopyIds, formats, refuse);
  const ground = linePattern === 'solid' ? shape : { ...shape, dash: linePattern };
  const title = projectTitle(column, slide, formats, refuse);
  return title ? [ground, { ...title, caption: true }] : [ground];
}

/** Une image attend ses octets, un connecteur la page entière : ses bouts suivent les objets qu’il relie, même hors de la zone. */
function projectMedia(object: BoardObject, slide: Slide, linkedCopyIds: ReadonlySet<string>, media: PptxMedia | undefined, refuse: Refuse): EditableBoardPresentationItem[] {
  if (!media) return refuse(t('un objet rattaché n’est pas une forme compatible ni un texte natif.'));
  if ((object.text?.length ?? 0) > limits.textUnits || forbiddenXmlText.test(object.text ?? '')) refuse(t('un texte est trop long ou contient un caractère incompatible.'));
  const color = (value: string) => normalizedColor(value, refuse);
  if (isConnectionLine(object)) {
    if (linkedCopyIds.has(object.id)) refuse(t('la zone contient une copie liée ou est elle-même une copie liée.'));
    if ((object.opacity ?? 1) !== 1) refuse(t('un objet est à demi transparent.'));
    const drawn = media.objects.get(object.id);
    if (!drawn) return refuse(t('un objet vient de changer. Relancez l’export.'));
    return projectLine(drawn, slide, media.objects, color);
  }
  if (object.type === 'pen') {
    if (linkedCopyIds.has(object.id)) refuse(t('la zone contient une copie liée ou est elle-même une copie liée.'));
    const drawn = media.objects.get(object.id);
    if (!drawn) return refuse(t('un objet vient de changer. Relancez l’export.'));
    return projectDrawing(drawn, slide, color);
  }
  verifyObject(object, linkedCopyIds, refuse);
  verifyPlace(object, slide, 0, refuse);
  const picture = media.pictures.get(object.id);
  return picture ? projectPicture(object, slide, picture, color) : refuse(t('une image n’a pas pu être lue.'));
}

export function buildEditablePowerPointScene(
  objects: readonly BoardObject[],
  sequence: PresentationSequence | undefined,
  linkedCopyIds: ReadonlySet<string>,
  textFormats?: readonly EditablePowerPointTextFormat[],
  plannerColumnIds?: ReadonlySet<string>,
  gridIds?: ReadonlySet<string>,
  tagColors?: TagColors,
  tableWords?: ReadonlyMap<string, TableWords>,
  media?: PptxMedia,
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

  // Les liaisons d’une carte mentale ne sont pas des objets : elles se déduisent des nœuds, et passent sous tout le reste.
  const known = media?.objects ?? byId;
  const mindMapBranches = objects.some(isMindMapNode) ? deriveMindMapBranches([...known.values()]) : [];
  /** La page connaît l’angle et le croquis, même si le serveur qui répond ne les donne pas encore. */
  const complete = (object: BoardObject): BoardObject => {
    const { rotation, rotationActive, turned, stickySketch } = known.get(object.id) ?? object;
    return { ...object, rotation, rotationActive, turned, stickySketch };
  };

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
    const inside = new Set(branch.map(({ id }) => id));
    const boughs = mindMapBranches.filter(({ toId }) => toId && inside.has(toId));
    const joined = new Set([...boughs, ...branch.flatMap(object => isConnectionLine(object) ? media?.objects.get(object.id) ?? [] : [])].flatMap(line => [line.fromId, line.toId]));
    const paintBranch = (value: string) => normalizedColor(value, refuse);
    const under = boughs.flatMap(line => projectLine(line, slide, known, paintBranch).map((item): EditableBoardPresentationItem => ({ ...item, caption: true })));
    // Un texte refermé vide ne se voit pas sur le tableau : il ne manque à personne.
    const shapes: EditableBoardPresentationItem[] = orderObjects(branch.filter(object => object.id !== frame.id && !(object.type === 'text' && blankText.test(object.text ?? ''))))
      .flatMap(source => {
        const object = complete(source);
        const items = turnItems(projectItems(object), object, slide);
        return object.groupId == null ? items : items.map(item => ({ ...item, groupId: object.groupId! }));
      });
    /** Ce qui dessine un objet, encore droit. */
    function projectItems(object: BoardObject): EditableBoardPresentationItem[] {
      return drawnColumn(object) ? projectColumn(object, slide, linkedCopyIds, formats, refuse)
        : object.type === 'image' || object.type === 'pen' || isConnectionLine(object) ? projectMedia(object, slide, linkedCopyIds, media, refuse)
        : object.type === 'table' ? [...projectTable(object, slide, linkedCopyIds, tableWords?.get(object.id), refuse), ...projectTableName(object, slide)]
        : [{ ...projectShape(object, slide, linkedCopyIds, formats, refuse), ...(joined.has(object.id) && { objectId: object.id }) },
          ...(object.type === 'sticky' ? projectSketch(object, slide, slide.paperOf(object).surface) : []), ...projectTags(object, slide, tagColors)];
    }
    const heading = projectTitle(frame, slide, formats, refuse);
    return { title, width: slide.w, height: slide.h, ...(background !== '#ffffff' && { background }), ...(heading && { heading }), shapes: [...under, ...shapes] };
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
  tableWords?: ReadonlyMap<string, TableWords>,
  media?: PptxMedia,
) {
  if (textFormats?.length) await preloadRichCanvasFonts(new Map(textFormats.map(({ objectId, format }) => [objectId, format])));
  return buildEditablePowerPointScene(objects, sequence, linkedCopyIds, textFormats, plannerColumnIds, gridIds, tagColors, tableWords, media);
}
