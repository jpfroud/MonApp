import { stillImage } from './images/gif.ts';
import type { BoardObject, Point } from './model';
import { isEditableRichTextLabelType, type BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { frameAppearance, frameBox, frameOutlineDash, frameTitleBox } from '../server/frame-appearance.mjs';
import { rotatedShapeBounds, shapeRotationDegrees } from '../server/shape-rotation.mjs';
import { cellLinkInk, cellLinks, linkedLines } from './table-cells/table-cell-links.ts';
import { isTextBackgroundColor } from '../server/text-background.mjs';
import { type CellTextObject, inkOnFill, orderObjects, paintedAreas, paperUnder, renderedLabelColor, textBackgroundInk, textStyle, titleOnFill } from './canvas-object-style.ts';
import { placedEmoji } from './emoji/placed-emojis.ts';
import { loadPlacedIcons, placedIcon, placedIconMarkup, wholeIconPlace, type PlacedIcon } from './icon-library/placed-icons.ts';
import type { BoardPaper } from './board-background.ts';
import { chartSectorPath, chartStyle, layoutBoardChart } from './board-chart-geometry';
import { readBoardChart } from './board-chart-view';
import { documentPreviewStyle, layoutDocumentPreview } from './board-document-preview';
import { lineAlign, lineDirections, readsRightToLeft } from './bidi.ts';
import { clearRichCanvasLayouts, plainCanvasBaseline, plainCanvasLines, preloadRichCanvasFonts, readRichCanvasTextLayout, visitRichCanvasText } from './board-rich-text-canvas.ts';
import { boardRichTextFontFamilies, boardRichTextFontFamily, type BoardRichTextFontFamily } from './board-rich-text-fonts.ts';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';
import { bpmnObjectGeometry, isBpmnShape, type BpmnGeometry } from './bpmn-shape.ts';
import { codeBlockColors, codeBlockMetrics, layoutCodeBlock } from './code-block';
import { resolveCardMirror } from './card-mirrors.ts';
import { connectionGeometry, connectionLabelArea, connectionLabelBackground, connectionLabelStyle, connectionVisualBounds, isConnectionLine, layoutConnectionLabel, lineCorners } from './connection-line';
import { frameTitleLine } from './frame-title-line.ts';
import { deriveMindMapBranches } from './mind-map';
import { hasImageCaption, imageCaptionBand, imageCaptionHidden, imageCaptionLayout } from './image-caption.ts';
import { bareFigure, figureDetails, isFigure, shownShape } from './figure-shapes.ts';
import { centersShapeLabel, outsideLabelBounds, shapeLabelArea, shapeLabelInset, shapeVertices } from './shape-geometry';
import { stickyTagBadge, stickyTagBadgeStyle, stickyTagChips, tagChipOutline } from './sticky-tag-badge';
import { stickyTextBox, stickyTextFont, stickyTextLayout } from './sticky-text-layout.ts';
import { roundedSticky, stickyBorderInk } from './sticky-appearance.ts';
import { projectStickySketch, sketchInk, stickySketchStrokeWidth } from './sticky-sketch.ts';
import { exportedTable, exportedTableFont, lanesLast, paperUnderName, type ExportedTable } from './dynamic-table/exported-table.ts';
import { layoutTable } from './table-style.ts';
import { shownWords, type TableWords } from './table-cells/table-words.ts';
import { cellFontFamily, cellRules, tableFontFormats, type CellLook } from './table-cell-format.ts';
import { videoTileColors, videoTileLayout } from './board-video-tile';
import { badgePaths, fileTileColors, fileTileLayout, isFileTile } from './files/file-tiles.ts';
import { t } from './i18n/text.ts';

type Box = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type Label = { size: number; weight: number; color: string; leading: number; align?: BoardObject['textAlign']; centered?: boolean;
  /** Aspect propre à une cellule de tableau. */
  look?: CellLook };
type Scene = {
  include: (box: Box) => void;
  clip: (box: Box, outline?: number | 'ellipse') => string;
  measure: CanvasRenderingContext2D | null;
  hasShadow: boolean;
  /** Ce qui se voit derrière l’objet en cours. */
  paper: BoardPaper;
  tableWords?: ReadonlyMap<string, TableWords>;
  tagColors?: ReadonlyMap<string, string>;
};

// hors traduction : polices.
const fontFamily = 'Inter, Segoe UI, sans-serif';
const ink = '#29263d';
const rasterUrl = /^data:image\/(png|jpeg|gif|webp|avif);base64,([a-z0-9+/]+={0,2})$/i;
const paintValue = /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|[a-z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([\da-z.%+,/\s-]+\))$/i;
const maxBytes = 32 * 1024 ** 2;

function xml(text: string) {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu, '\uFFFD')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

function n(value: number) {
  if (!Number.isFinite(value)) throw new Error(t('Une coordonnée du tableau empêche l’export SVG.'));
  return Number(value.toFixed(4));
}

/**
 * Écriture que tous les logiciels lisent : une transparence à part de sa couleur (LibreOffice peint `#rrggbbaa` en noir), et les espaces
 * gardés sur chaque texte (Chromium et WebKit ignorent ce réglage posé sur un groupe). Le texte des objets est échappé : il n’est pas touché.
 */
function portableMarkup(markup: string) {
  return markup.replace(/<text (?!xml:space)/gu, '<text xml:space="preserve" ')
    .replace(/ (fill|stroke)="(#[\da-f]{6})([\da-f]{2})"/giu, (_, name: string, color: string, alpha: string) =>
      ` ${name}="${color}" ${name}-opacity="${Math.round(parseInt(alpha, 16) / 2.55) / 100}"`);
}

function paint(value: string | undefined, fallback: string) {
  const color = value?.trim().replace(/\s+/g, ' ');
  return color && paintValue.test(color) ? color : fallback;
}

function rasterSource(value?: string) {
  if (!value || value.length > 750_000) return undefined;
  const match = rasterUrl.exec(value);
  if (!match) return undefined;
  try {
    // Reject non-raster data with a misleading image MIME type.
    const bytes = atob(match[2].slice(0, 32));
    switch (match[1].toLowerCase()) {
      case 'png': return bytes.startsWith('\x89PNG\r\n\x1a\n') ? value : undefined;
      case 'jpeg': return bytes.startsWith('\xff\xd8\xff') ? value : undefined;
      case 'gif': return /^GIF8[79]a/.test(bytes) ? stillImage(value) : undefined;
      case 'webp': return bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP' ? value : undefined;
      case 'avif': return bytes.slice(4, 8) === 'ftyp' ? value : undefined;
    }
  } catch {
    return undefined;
  }
}

function rect(box: Box, radius = 0) {
  const { x, y, w, h } = box;
  return `x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${radius ? ` rx="${n(Math.min(radius, w / 2, h / 2))}"` : ''}`;
}

function shapeElement(object: BoardObject, attrs: string) {
  const shape = shownShape(object) ?? (object.type === 'ellipse' ? 'ellipse' : 'rounded-rectangle');
  const { x, y, w, h } = object;
  if (shape === 'ellipse') return `<ellipse cx="${n(x + w / 2)}" cy="${n(y + h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}" ${attrs}/>`;
  const points = isBpmnShape(shape) ? undefined : shapeVertices[shape];
  const place = (vertices: readonly (readonly [number, number])[]) => vertices.map(([px, py]) => `${n(x + px * w)},${n(y + py * h)}`).join(' ');
  const details = (isFigure(shape) && figureDetails[shape] || []).map(({ points: drawn, closed }) => closed ? `<polygon points="${place(drawn)}" ${attrs}/>`
    : `<polyline points="${place(drawn)}" ${attrs.replace(/fill="[^"]*"/u, 'fill="none"')}/>`).join('');
  if (points) return `<polygon points="${place(points)}" ${bareFigure(shape) ? attrs.replace(/ stroke="[^"]*"/u, '') : attrs}/>${details}`;
  return `<rect ${rect(object, shape === 'rounded-rectangle' ? 10 : 0)} ${attrs}/>`;
}

function bpmnElement({ body, center, outline, radius, strokeFactor, markers }: BpmnGeometry, fill: string, stroke: string, width: number) {
  const attrs = `fill="${fill}"${width ? ` stroke="${stroke}" stroke-width="${n(width * strokeFactor)}"` : ''}`;
  let bodyMarkup: string;
  if (outline === 'ellipse') {
    bodyMarkup = `<ellipse cx="${n(center.x)}" cy="${n(center.y)}" rx="${n(body.w / 2)}" ry="${n(body.h / 2)}" ${attrs}/>`;
  } else if (outline === 'diamond') {
    const points = `${n(center.x)},${n(body.y)} ${n(body.x + body.w)},${n(center.y)} ${n(center.x)},${n(body.y + body.h)} ${n(body.x)},${n(center.y)}`;
    bodyMarkup = `<polygon points="${points}" ${attrs}/>`;
  } else bodyMarkup = `<rect ${rect(body, radius)} ${attrs}/>`;
  if (!width) return bodyMarkup;
  const marks = markers.map(marker => {
    const style = `fill="none" stroke="${stroke}" stroke-width="${n(width * marker.strokeFactor)}"`;
    if (marker.kind === 'ellipse') {
      return `<ellipse cx="${n(marker.cx)}" cy="${n(marker.cy)}" rx="${n(marker.rx)}" ry="${n(marker.ry)}" ${style}/>`;
    }
    const points = marker.points.map(point => `${n(point.x)},${n(point.y)}`).join(' ');
    return `<polyline points="${points}" ${style}/>`;
  }).join('');
  return bodyMarkup + marks;
}

function pointAt(object: Box, local: Point): Point {
  return { x: object.x + local.x, y: object.y + local.y };
}

function pathData(paths: readonly (readonly Point[])[]) {
  return paths.map(points => points.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'} ${n(x)} ${n(y)}`).join(' ')).join(' ');
}

function penPath(object: BoardObject) {
  const path = object.points?.map(point => pointAt(object, point)) ?? [];
  if (path.length === 1) path.push({ x: path[0].x + 0.1, y: path[0].y });
  return path;
}

function connectionMarkup({ drawn: path, heads, tips, dash }: ReturnType<typeof connectionGeometry>, stroke: string, width: number) {
  let route: string;
  if (path.kind === 'curve') {
    const [start, ...points] = path.points;
    route = `M ${n(start.x)} ${n(start.y)} C ${points.map(({ x, y }) => `${n(x)} ${n(y)}`).join(' ')}`;
  } else {
    // Même arrondi que l’arc du canevas, donné par ses deux points de contact.
    route = lineCorners(path.points).map(({ point, radius }, index, corners) => {
      if (!radius) return `${index ? 'L' : 'M'} ${n(point.x)} ${n(point.y)}`;
      const toward = (other: Point) => {
        const share = radius / Math.hypot(other.x - point.x, other.y - point.y);
        return { x: point.x + (other.x - point.x) * share, y: point.y + (other.y - point.y) * share };
      };
      const before = corners[index - 1].point, after = corners[index + 1].point;
      const from = toward(before), to = toward(after);
      const sweep = (point.x - before.x) * (after.y - point.y) - (point.y - before.y) * (after.x - point.x) > 0 ? 1 : 0;
      return `L ${n(from.x)} ${n(from.y)} A ${n(radius)} ${n(radius)} 0 0 ${sweep} ${n(to.x)} ${n(to.y)}`;
    }).join(' ');
  }
  const arrows = pathData(heads);
  const style = `fill="none" stroke="${stroke}" stroke-width="${width}"`;
  const ends = tips.map(({ points, filled }) => `<path d="${pathData([points])} Z" fill="${filled ? stroke : 'none'}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>`).join('');
  if (!dash.length) return `<path d="${arrows ? `${route} ${arrows}` : route}" ${style}/>${ends}`;
  return `<path d="${route}" ${style} stroke-dasharray="${dash.map(n).join(' ')}"/>`
    + (arrows ? `<path d="${arrows}" ${style}/>` : '') + ends;
}

function connectionLabel(scene: Scene, object: BoardObject, start: Point, end: Point, loopRight?: number, labelCenter?: Point) {
  const area = connectionLabelArea(object, start, end, 1, loopRight, labelCenter);
  if (!area) return '';
  const { italic, weight, size, color } = connectionLabelStyle(object);
  if (scene.measure) scene.measure.font = `${italic} ${weight} ${size}px ${fontFamily}`;
  const label = layoutConnectionLabel(area, text => scene.measure?.measureText(text).width ?? Array.from(text).length * size * 0.55);
  if (!label) return '';
  const rtl = lineDirections(object.text ?? '', label.rows.map(row => row.text));
  return `<rect ${rect(label, 5)} fill="${connectionLabelBackground}"/>`
    + label.rows.map((row, index) => `<text x="${n(label.center.x)}" y="${n(row.y)}"${rtl?.[index] ? ' direction="rtl"' : ''} dominant-baseline="central" text-anchor="middle" font-family="${fontFamily}" font-size="${n(label.size)}" font-weight="${weight}" font-style="${italic}" fill="${paint(color, ink)}">${xml(row.text)}</text>`).join('');
}

function label(scene: Scene, object: BoardObject, text: string, box: Box, style: Label) {
  if (!text || style.size <= 0 || box.w <= 0 || box.h <= 0) return '';
  const italic = (style.look ? style.look.italic : object.fontStyle === 'italic') ? 'italic' : 'normal';
  const align = style.look?.align ?? object.textAlign ?? style.align;
  const family = style.look ? cellFontFamily(style.look, fontFamily) : fontFamily;
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
  const x = n(box.x + (anchor === 'middle' ? box.w / 2 : anchor === 'end' ? box.w : 0));
  if (scene.measure) scene.measure.font = `${italic} ${style.weight} ${style.size}px ${family}`;
  const measure = (value: string) => scene.measure?.measureText(value).width ?? [...value].length * style.size * 0.55;
  const lines = object.type === 'frame' ? [frameTitleLine(text, box.w, style.size, measure)].filter(Boolean)
    : plainCanvasLines(text, { width: box.w, height: box.h }, style.leading, measure);
  if (!lines.length) return '';
  // SVG viewers can apply text-before-edge differently to tspans: position each line by its alphabetic baseline, as the canvas does.
  // hors traduction : lettres mesurées, jamais montrées.
  const baseline = box.y + plainCanvasBaseline(style.size, style.leading, scene.measure?.measureText('Égj'))
    + (style.centered ? Math.max(0, (box.h - lines.length * style.leading) / 2) : 0);
  const written = (value: string) => xml(value.replaceAll('\t', '    '));
  // Une adresse web se voit dans une cellule, comme à l’écran.
  const links = style.look ? cellLinks(text) : [];
  const linked = links.length ? linkedLines(text, lines, links) : undefined;
  const content = (line: string, i: number) => linked
    ? linked[i].map(part => part.link ? `<tspan fill="${cellLinkInk}" text-decoration="underline">${written(part.text)}</tspan>` : written(part.text)).join('') : written(line);
  const rtl = lineDirections(text, lines);
  const chosen = style.look ? style.look.natural ? undefined : style.look.align : object.textAlign;
  const lineEdge = (i: number) => lineAlign(align ?? 'left', chosen, rtl?.[i]);
  const area = { x: box.x, width: box.w };
  const rules = !style.look?.underline && !style.look?.strikethrough ? '' : lines.flatMap((line, i) =>
    cellRules(rtl ? { ...style.look!, align: lineEdge(i) } : style.look!, style.size, area, baseline + i * style.leading, measure(line.replaceAll('\t', '    '))))
    .map(rule => `<rect ${rect(rule)} fill="${style.color}"/>`).join('');
  const clip = `clip-path="${scene.clip(box)}"`;
  const look = `font-family="${style.look?.family ? xml(family) : family}" font-size="${n(style.size)}" font-weight="${style.weight}" font-style="${italic}"`;
  const words = rtl ? directedLines(lines.map((line, i) => ({ content: content(line, i), align: lineEdge(i), y: baseline + i * style.leading })), rtl, box, `${look} fill="${style.color}" ${clip}`)
    : `<text xml:space="preserve" ${look} text-anchor="${anchor}" fill="${style.color}" ${clip}>${lines.map((line, i) =>
      `<tspan x="${x}" y="${n(baseline + i * style.leading)}">${content(line, i)}</tspan>`).join('')}</text>`;
  return words + (rules && `<g ${clip}>${rules}</g>`);
}

/** Le sens d’un texte SVG vaut pour toutes ses lignes : celles qui se lisent autrement s’écrivent chacune dans le sien. */
function directedLines(lines: readonly { content: string; align: 'left' | 'center' | 'right'; y: number }[], rtl: readonly boolean[], box: Box, look: string) {
  return lines.map(({ content, align, y }, index) => {
    const x = box.x + (align === 'center' ? box.w / 2 : align === 'right' ? box.w : 0);
    // De droite à gauche, le début d’une ligne est à droite.
    const anchor = align === 'center' ? 'middle' : (align === 'right') === rtl[index] ? 'start' : 'end';
    return `<text xml:space="preserve" x="${n(x)}" y="${n(y)}" direction="${rtl[index] ? 'rtl' : 'ltr'}" text-anchor="${anchor}" ${look}>${content}</text>`;
  }).join('');
}

function stickyLabel(scene: Scene, object: BoardObject, text: string) {
  const layout = stickyTextLayout(object, text);
  if (!layout.lines.length) return '';
  const box = { x: object.x + layout.padding, y: object.y + layout.paddingTop, w: layout.width, h: layout.height };
  const anchor = layout.align === 'center' ? 'middle' : layout.align === 'right' ? 'end' : 'start';
  const x = n(box.x + (anchor === 'middle' ? box.w / 2 : anchor === 'end' ? box.w : 0));
  const baseline = box.y + layout.offset + layout.baseline;
  if (layout.rtl) return directedLines(layout.lines.map((line, index) => ({ content: xml(line.replaceAll('\t', '    ')), align: layout.align, y: baseline + index * layout.leading })), layout.rtl, box,
    `font-family="${xml(stickyTextFont)}" font-size="${n(layout.size)}" font-weight="${layout.weight}" font-style="${layout.italic}" fill="${paint(textStyle(object, false, scene.paper.surface).textColor, ink)}" clip-path="${scene.clip({ ...box, x: object.x, w: object.w })}"`);
  const spans = layout.lines.map((line, index) =>
    `<tspan x="${x}" y="${n(baseline + index * layout.leading)}">${xml(line.replaceAll('\t', '    '))}</tspan>`).join('');
  return `<text xml:space="preserve" font-family="${xml(stickyTextFont)}" font-size="${n(layout.size)}" font-weight="${layout.weight}" font-style="${layout.italic}" text-anchor="${anchor}" fill="${paint(textStyle(object, false, scene.paper.surface).textColor, ink)}" clip-path="${scene.clip({ ...box, x: object.x, w: object.w })}">${spans}</text>`;
}

/** Le tracé d’une icône, à sa place dans le cadre de l’objet ; recadrée, seule la partie gardée paraît. */
function placedIconElement(scene: Scene, { x, y, w, h }: BoardObject, icon: PlacedIcon, attributes: string) {
  const { width, height } = icon.crop ?? { width: 1, height: 1 }, unit = Math.min(w / width, h / height);
  const shown = { x: x + (w - width * unit) / 2, y: y + (h - height * unit) / 2, w: width * unit, h: height * unit };
  const whole = wholeIconPlace(icon, shown.x, shown.y, shown.w);
  const place = `transform="translate(${n(whole.x)} ${n(whole.y)}) scale(${n(whole.side / 24)})"`;
  return icon.crop ? `<g clip-path="${scene.clip(shown)}"${attributes}><g ${place}>${placedIconMarkup(icon)}</g></g>`
    : `<g ${place}${attributes}>${placedIconMarkup(icon)}</g>`;
}

function imageCaption(scene: Scene, object: BoardObject) {
  if (!hasImageCaption(object) || imageCaptionHidden(object)) return '';
  const text = object.text!;
  const size = object.fontSize ?? 14;
  const weight = object.fontWeight === 'bold' ? 700 : 550;
  if (scene.measure) scene.measure.font = `${object.fontStyle === 'italic' ? 'italic' : 'normal'} ${weight} ${size}px ${fontFamily}`;
  const { band, text: area, leading } = imageCaptionLayout(object, width => plainCanvasLines(text, { width, height: object.h }, size * 1.35,
    value => scene.measure?.measureText(value).width ?? [...value].length * size * 0.55).length);
  return `<rect ${rect(band)} fill="${imageCaptionBand}"/>${label(scene, object, text, area, { size, weight, color: paint(object.textColor, ink), leading, align: 'center' })}`;
}

function richObjectLabel(scene: Scene, object: BoardObject, text: string, format: BoardLabelTextFormat, area: Box, baseInk: string, paper?: BoardPaper) {
  const sticky = object.type === 'sticky';
  const stickyBox = sticky ? stickyTextBox(object) : undefined;
  const box = stickyBox ? { x: object.x + stickyBox.padding, y: object.y + stickyBox.paddingTop, width: stickyBox.width, height: stickyBox.height }
    : { x: area.x, y: area.y, width: area.w, height: area.h };
  const { width, height } = box;
  const baseColor = paint(baseInk, ink);
  const layout = readRichCanvasTextLayout(object, text, format, box, baseColor, paper);
  if (!layout) return undefined;
  if (width <= 0 || height <= 0 || layout.size < (sticky ? 4 : 7) || !layout.lines.length) return '';
  const markup: string[] = [];
  visitRichCanvasText(layout, box, {
    highlight: (area, color) => { markup.push(`<rect ${rect({ x: area.x, y: area.y, w: area.width, h: area.height })} fill="${paint(color, 'none')}"/>`); },
    text(value, x, baseline, style, rtl) {
      const family = style.family ? boardRichTextFontFamily(style.family) : sticky ? stickyTextFont : fontFamily;
      markup.push(`<text x="${n(x)}" y="${n(baseline)}"${rtl ? ' direction="rtl" text-anchor="end"' : ''} font-family="${xml(family)}" font-weight="${n(style.fontWeight)}" font-style="${style.fontStyle === 'italic' ? 'italic' : 'normal'}" fill="${paint(style.color, baseColor)}">${xml(value)}</text>`);
    },
    rule(x, y, w, h, color) {
      markup.push(`<rect ${rect({ x, y, w, h })} fill="${paint(color, baseColor)}"/>`);
    },
  });
  return `<g xml:space="preserve" font-size="${n(layout.size)}" clip-path="${scene.clip({ x: box.x, y: box.y, w: width, h: height })}">${markup.join('')}</g>`;
}

function objectLabel(scene: Scene, object: BoardObject, text: string, bpmnLabel?: Box, rich?: BoardLabelTextFormat, textBackground?: string) {
  const frame = object.type === 'frame';
  if (frame && object.frameTitleHidden) return '';
  const textOnly = object.type === 'text';
  const paper = textBackground ? { surface: textBackground, ink: textBackgroundInk(textBackground) } : scene.paper;
  const { fontSize: size, padding, textColor } = textStyle(object, false, scene.paper.surface);
  const onSurface = textOnly || bpmnLabel || frame && !titleOnFill(object);
  const labelInk = renderedLabelColor(object, textColor, onSurface ? paper.ink : undefined);
  const area = shapeLabelArea(object, bpmnLabel);
  const { box } = area;
  const inset = shapeLabelInset(area, padding);
  const outside = outsideLabelBounds(object);
  if (outside) scene.include(outside);
  const title = frame ? frameTitleBox(object, size) : undefined;
  const labelBox = title ? { x: title.x, y: title.y, w: title.width, h: title.height }
    : { x: box.x + inset, y: box.y + inset, w: box.w - 2 * inset, h: box.h - 2 * inset };
  if (rich) {
    const markup = richObjectLabel(scene, object, text, rich, labelBox, labelInk, paper);
    if (markup !== undefined) return markup;
  }
  if (!text) return '';
  if (object.type === 'sticky') return stickyLabel(scene, object, text);
  if (frame && size > 0 && labelBox.w > 0) scene.include(labelBox);
  return label(scene, object, text, labelBox, {
    size,
    weight: object.fontWeight === 'bold' ? 700 : frame ? 650 : 550,
    color: paint(labelInk, ink),
    leading: size * 1.35,
    align: bpmnLabel ? 'center' : undefined,
    centered: centersShapeLabel(object),
  });
}

function table(scene: Scene, object: BoardObject, stroke: string, strokeWidth: number) {
  const layout = layoutTable(object, { x: object.x, y: object.y, width: object.w, height: object.h }, scene.paper.surface);
  const fills = layout.cells.flatMap(({ x, y, width, height, fill }) => fill
    ? [`<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" fill="${paint(fill, 'none')}"/>`] : []).join('');
  const cells = layout.cells.map(cell => {
    const { x, y, width, height } = layout.inner(cell);
    const words = cell.text ? shownWords(scene.tableWords?.get(object.id), cell) : undefined;
    if (words) {
      const { look } = cell, child: CellTextObject = { ...object, cellWeight: look.weight === 700 ? 700 : 400, id: `mots:${object.id}:${cell.row}:${cell.column}`, type: 'text', fontSize: cell.font, fontWeight: look.weight === 700 ? 'bold' : 'normal', fontStyle: look.italic ? 'italic' : 'normal', textAlign: look.natural ? undefined : look.align };
      return richObjectLabel(scene, child, cell.text, words, { x, y, w: width, h: height }, look.color ?? ink, { surface: cell.paper });
    }
    return label(scene, object, cell.shown, { x, y, w: width, h: height },
      { size: cell.font, weight: cell.look.weight, color: paint(cell.look.color, ink), leading: cell.font * 1.35, look: cell.look });
  }).join('');
  const line = `fill="none" stroke="${stroke}" stroke-width="${n(strokeWidth || 1)}"`;
  const grid = layout.lines.length && object.strokeWidth !== 0 ? `<path d="${pathData(layout.lines)}" ${line}/>` : '';
  const outline = fills && object.strokeWidth !== 0 ? `<rect ${rect(object, 10)} ${line}/>` : '';
  return (fills && `<g clip-path="${scene.clip(object, 10)}">${fills}</g>`) + outline + grid + cells;
}

/** Nom, type des colonnes ou vue « Colonnes » d’un tableau dynamique. */
function tableMarks({ marks }: ExportedTable, paper: BoardPaper, opacity = 1) {
  if (opacity <= 0) return '';
  const content = marks.map(mark => {
    if (mark.kind === 'rect') return `<rect ${rect(mark, mark.radius)} fill="${mark.fill}"${mark.stroke ? ` stroke="${mark.stroke}"` : ''}/>`;
    if (mark.kind === 'icon') return `<path d="${mark.path}" transform="translate(${n(mark.x)} ${n(mark.y)}) scale(${n(mark.side / 24)})" fill="none" stroke="${paint(mark.color, ink)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
    return `<text xml:space="preserve" x="${n(mark.x)}" y="${n(mark.baseline)}"${singleLine(mark.text, mark.end)} font-family="${exportedTableFont}" font-size="${n(mark.size)}" font-weight="${mark.weight}" fill="${mark.onPaper ? paint(paper.ink ?? inkOnFill(paper.surface), ink) : mark.color}">${xml(mark.text)}</text>`;
  }).join('');
  return content && `<g opacity="${n(Math.min(1, Math.max(0, opacity)))}">${content}</g>`;
}

function codeBlock(scene: Scene, object: BoardObject) {
  const layout = layoutCodeBlock(object.text, object);
  if (!layout) return '';
  const { header, textClip, label, lineNumberX, lines } = layout;
  const { radius, fontFamily, fontSize, headerFontSize } = codeBlockMetrics;
  const { surface, header: headerFill, border, muted, text, label: labelFill } = codeBlockColors;
  const outerClip = scene.clip(object, radius);
  const chrome = `<rect ${rect(object, radius)} fill="${surface}"/>`
    + `<rect ${rect(header)} fill="${headerFill}"/>`
    + `<text x="${n(label.x)}" y="${n(label.baseline)}" font-family="${xml(fontFamily)}" font-size="${headerFontSize}" font-weight="600" fill="${labelFill}">${xml(t('Bloc de code'))}</text>`;
  const outline = `<rect ${rect(object, radius)} fill="none" stroke="${border}"/>`;
  if (!lines.length) return `<g clip-path="${outerClip}">${chrome}</g>${outline}`;
  const numbers = lines.map(line => `<tspan x="${n(lineNumberX)}" y="${n(line.baseline)}">${line.number}</tspan>`).join('');
  const source = lines.map(line => `<tspan x="${n(textClip.x)}" y="${n(line.baseline)}">${xml(line.text)}</tspan>`).join('');
  return `<g clip-path="${outerClip}">${chrome}`
    + `<g font-family="${xml(fontFamily)}" font-size="${fontSize}">`
    + `<text text-anchor="end" fill="${muted}">${numbers}</text>`
    + `<text xml:space="preserve" fill="${text}" clip-path="${scene.clip(textClip)}">${source}</text>`
    + `</g></g>${outline}`;
}

function documentPreview(scene: Scene, object: BoardObject) {
  const { paper, border, radius } = documentPreviewStyle;
  const surface = `<rect ${rect(object, radius)} fill="${paper}" stroke="${border}"/>`;
  const { clip, lines } = layoutDocumentPreview(object);
  if (!lines.length) return surface;
  const content = lines.map(line => `<text x="${n(line.x)}" y="${n(line.y)}" font-size="${line.size}" font-weight="${line.weight}" fill="${line.color}">${xml(line.text)}</text>`).join('');
  return `${surface}<g clip-path="${scene.clip(clip)}" font-family="${fontFamily}">${content}</g>`;
}

function chartPreview(scene: Scene, object: BoardObject) {
  const { paper, border, radius } = chartStyle;
  const surface = `<rect ${rect(object, radius)} fill="${paper}" stroke="${border}"/>`;
  const chart = readBoardChart(object);
  if (!chart || object.w <= 0 || object.h <= 0) return surface;
  const layout = layoutBoardChart(chart, object);
  const lines = layout.strokes.map(item => `<path d="${pathData([item.points])}" fill="none" stroke="${item.color}" stroke-width="${item.width}" stroke-linejoin="round"/>`).join('');
  const bars = layout.rects.map(item => `<rect ${rect(item)} fill="${item.color}"/>`).join('');
  const slices = layout.sectors.map(item => `<path d="${chartSectorPath(item)}" fill="${item.color}"/>`).join('');
  const dots = layout.dots.map(item => `<circle cx="${n(item.x)}" cy="${n(item.y)}" r="${item.r}" fill="${item.color}"/>`).join('');
  const labels = layout.texts.map(item => `<text x="${n(item.x)}" y="${n(item.y)}" text-anchor="${item.align === 'right' ? 'end' : item.align === 'center' ? 'middle' : 'start'}" font-size="${item.size}" font-weight="${item.weight ?? 500}" fill="${item.color}">${xml(item.text)}</text>`).join('');
  return `${surface}<g clip-path="${scene.clip(object, radius)}" font-family="${fontFamily}">${lines}${bars}${slices}${dots}${labels}</g>`;
}

/** Une ligne lue de droite à gauche garde sa place : la ponctuation suit le sens des mots, comme à l’écran. En SVG, son début est à droite. */
function singleLine(text: string, atEnd = false) {
  const rtl = readsRightToLeft(text);
  return `${rtl ? ' direction="rtl"' : ''}${atEnd !== rtl ? ' text-anchor="end"' : ''}`;
}

function drawObject(scene: Scene, item: BoardObject, index: Map<string, BoardObject>, rich?: BoardLabelTextFormat, textBackground?: string) {
  const object = item.type === 'card' ? resolveCardMirror(item, index) : item;
  const { type } = object;
  const line = isConnectionLine(object);
  const pen = type === 'pen';
  const frame = type === 'frame';
  const sticky = type === 'sticky';
  const shape = type === 'rect' || type === 'ellipse';
  const bpmn = shape ? bpmnObjectGeometry(object) : undefined;
  const strokeWidth = object.strokeWidth ?? (line || pen ? 2.5 : sticky || frame ? 1 : 1.8);
  const defaultStroke = frame ? frameAppearance(object).stroke : sticky ? stickyBorderInk(object)
    : type === 'card' || type === 'table' || type === 'image' ? '#d7d9e9' : paint(object.color, '#8065e9');
  const stroke = paint(object.stroke, defaultStroke);
  const width = n(Math.max(strokeWidth, 0));
  let content = '';
  if (!line) scene.include(frame ? frameBox(object) : object);
  if (line) {
    const geometry = connectionGeometry(object, index);
    scene.include(connectionVisualBounds(object, geometry));
    if (width) content = connectionMarkup(geometry, stroke, width);
    content += connectionLabel(scene, object, geometry.start, geometry.end, geometry.loopRight, geometry.labelCenter);
  } else if (pen) {
    const points = penPath(object);
    for (const { x, y } of points) scene.include({ x, y, w: 0, h: 0 });
    if (points.length && width) content = `<path d="${pathData([points])}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
  } else if (type === 'code') {
    content = codeBlock(scene, object);
  } else if (type === 'document') {
    content = documentPreview(scene, object);
  } else if (type === 'chart') {
    content = chartPreview(scene, object);
  } else if (isFileTile(object) && object.w > 0 && object.h > 0) {
    const { radius, surface, border, badge, page, lines } = fileTileLayout(object, (text, size) => {
      if (scene.measure) scene.measure.font = `600 ${size}px ${fontFamily}`;
      return scene.measure?.measureText(text).width ?? Array.from(text).length * size * 0.56;
    });
    const paths = badgePaths(badge);
    const line = (text: string, x: number, y: number, size: number, weight: number, ink: string, anchor = 'start') =>
      `<text x="${n(x)}" y="${n(y)}" text-anchor="${anchor}" font-family="${fontFamily}" font-size="${n(size)}" font-weight="${weight}" fill="${ink}">${xml(text)}</text>`;
    const clip = scene.clip({ x: object.x, y: object.y, w: object.w, h: object.h });
    content = `<rect ${rect(object, radius)} fill="${paint(object.fill, surface)}"${width ? ` stroke="${paint(object.stroke, border)}" stroke-width="${width}"` : ''}/><g clip-path="${clip}">`
      + (page ? `<rect ${rect(page, 0)} fill="${fileTileColors.page}"/>` : '')
      + `<path d="${pathData([paths.page])} Z" fill="${badge.color}"/><path d="${pathData([paths.fold])} Z" fill="#ffffff" fill-opacity=".4"/>`
      + line(badge.text, badge.x + badge.w / 2, badge.y + badge.h * 0.72, badge.fontSize, 700, '#ffffff', 'middle')
      + lines.map(({ text, x, y, size, bold, color }) => line(text, x, y, size, bold ? 600 : 400, paint(object.textColor, color))).join('') + '</g>';
  } else if (type === 'video' && object.w > 0 && object.h > 0) {
    const { radius, fontSize, disc, center, play, label, labelBaseline, labelWidth } = videoTileLayout(object);
    const outline = width ? ` stroke="${paint(object.stroke, videoTileColors.border)}" stroke-width="${width}"` : '';
    const fill = paint(object.fill, videoTileColors.surface);
    const ink = paint(object.textColor, videoTileColors.label);
    const labelClip = scene.clip({ x: center.x - labelWidth / 2, y: labelBaseline - fontSize, w: labelWidth, h: fontSize * 1.3 });
    content = `<rect ${rect(object, radius)} fill="${fill}"${outline}/>`
      + `<circle cx="${n(center.x)}" cy="${n(center.y)}" r="${n(disc)}" fill="${videoTileColors.disc}"/>`
      + `<path d="${pathData([play])} Z" fill="${videoTileColors.play}"/>`
      + `<text x="${n(center.x)}" y="${n(labelBaseline)}" clip-path="${labelClip}" text-anchor="middle" font-family="${fontFamily}" font-size="${n(fontSize)}" font-weight="600" fill="${ink}">${xml(label)}</text>`;
  } else {
    const source = type === 'image' ? rasterSource(object.url) : undefined;
    const tag = sticky ? stickyTagBadge(object) : null;
    if (type === 'text' && textBackground) {
      content = `<rect ${rect(object)} fill="${textBackground}"/>`;
    } else if (type !== 'text' && (!source || object.fill || object.stroke)) {
      const fill = source && !object.fill ? 'none' : paint(object.fill, sticky ? paint(object.color, '#fff1a5') : frame ? '#ffffffc9' : '#fff');
      const shadow = (sticky || type === 'card') && object.w >= 55;
      scene.hasShadow ||= shadow;
      const dash = frame && width ? frameOutlineDash(object.linePattern ?? 'solid', strokeWidth, 2 * (object.w + object.h)) : [];
      const dashAttrs = dash.length ? ` stroke-dasharray="${dash.map(n).join(' ')}"` : '';
      const attrs = `fill="${fill}"${width && (!source || object.stroke) ? ` stroke="${stroke}" stroke-width="${width}"${dashAttrs}` : ''}${shadow ? ' filter="url(#board-shadow)"' : ''}`;
      if (bpmn) content = bpmnElement(bpmn, fill, stroke, Math.max(0, strokeWidth));
      else content = shape || roundedSticky(object) ? shapeElement(object, attrs)
        : `<rect ${rect(frame ? frameBox(object) : object, sticky ? 7 : frame ? 8 : 10)} ${attrs}/>`;
    }
    if (sticky && object.stickySketch?.length && object.w > 0 && object.h > 0) {
      const width = stickySketchStrokeWidth(object.w, object.h);
      const strokes = projectStickySketch(object).map(stroke => stroke.length === 1
        ? `<circle cx="${n(stroke[0].x)}" cy="${n(stroke[0].y)}" r="${n(width / 2)}" fill="${sketchInk(object, scene.paper.surface)}"/>`
        : `<path d="${pathData([stroke])}" fill="none" stroke="${sketchInk(object, scene.paper.surface)}" stroke-width="${n(width)}"/>`);
      content += `<g clip-path="${scene.clip(object, roundedSticky(object) ? 'ellipse' : 7)}">${strokes.join('')}</g>`;
    }
    if (source) {
      const alternative = object.imageAlt === '' ? ' aria-hidden="true"'
        : object.imageAlt ? ` role="img" aria-label="${xml(object.imageAlt)}"` : '';
      const icon = object.w > 0 && object.h > 0 ? placedIcon(object.url) : undefined;
      content += icon ? placedIconElement(scene, object, icon, alternative)
        : `<image ${rect(object)} preserveAspectRatio="xMidYMid meet" xlink:href="${placedEmoji(object.url)?.source ?? source}"${alternative}/>`;
    }
    content += type === 'table' ? table(scene, object, stroke, width)
      : source ? imageCaption(scene, object) : objectLabel(scene, object, type === 'image' ? t('Image non intégrée') : object.text ?? '', bpmn?.label, rich, textBackground);
    const chips = tag && stickyTagChips(object, scene.tagColors);
    if (chips) for (const chip of chips) {
      content += `<rect ${rect(chip, 5 * chip.scale)} fill="${chip.fill}"/>`
        + `<rect ${rect({ x: chip.x + 0.5, y: chip.y + 0.5, w: chip.w - 1, h: chip.h - 1 }, 5 * chip.scale - 0.5)} fill="none" stroke="${chip.ink}" stroke-opacity="${tagChipOutline}"/>`
        + `<text x="${n(chip.x + 7 * chip.scale)}" y="${n(chip.y + chip.h / 2)}" dominant-baseline="central" font-family="${fontFamily}" font-size="${n(stickyTagBadgeStyle.size * chip.scale)}" font-weight="650" fill="${chip.ink}"`
        + `${singleLine(chip.label)} clip-path="${scene.clip({ x: chip.x + 6 * chip.scale, y: chip.y, w: chip.w - 12 * chip.scale, h: chip.h })}">${xml(chip.label)}</text>`;
    } else if (tag) {
      const style = stickyTagBadgeStyle;
      const styleAttrs = `y="${n(tag.y + tag.h / 2)}" dominant-baseline="central" font-family="${fontFamily}" font-size="${n(style.size * tag.scale)}" font-weight="650" fill="${style.ink}"`;
      content += `<rect ${rect(tag, 5 * tag.scale)} fill="${style.fill}"/>`;
      content += `<text x="${n(tag.x + 7 * tag.scale)}" ${styleAttrs}${singleLine(tag.label)} clip-path="${scene.clip({ x: tag.x + 6 * tag.scale, y: tag.y, w: tag.labelWidth + 1, h: tag.h })}">${xml(tag.label)}</text>`;
      if (tag.count) content += `<text x="${n(tag.x + tag.w - 7 * tag.scale)}" text-anchor="end" ${styleAttrs}>${tag.count}</text>`;
    }
  }
  const opacity = n(Math.min(1, Math.max(0, object.opacity ?? 1)));
  // Un objet transparent ne se voit pas : son texte ne se lit pas non plus dans le fichier.
  if (opacity === 0) return '';
  return content && (opacity === 1 ? content : `<g opacity="${opacity}">${content}</g>`);
}

type BoardSvgOptions = { area?: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>; referenceScene?: readonly BoardObject[];
  textBackgrounds?: ReadonlyMap<string, string>; tagColors?: ReadonlyMap<string, string>;
  /** Objets à écrire ; les autres n’entrent pas dans le fichier, même hors du cadre. */
  visible?: (object: BoardObject) => boolean;
  /** Tableaux dynamiques à dessiner en vue « Colonnes ». */
  lanes?: ReadonlyMap<string, string>;
  /** Mots mis en forme que le serveur garde à part, par tableau. */
  tableWords?: ReadonlyMap<string, TableWords> };

const svgFontFiles = {
  sans: { normal: 'NotoSans-VF.woff2', italic: 'NotoSans-Italic-VF.woff2' },
  serif: { normal: 'NotoSerif-VF.woff2', italic: 'NotoSerif-Italic-VF.woff2' },
  mono: { normal: 'NotoSansMono-VF.woff2' },
} as const;

async function inlineSvgFonts(formats: ReadonlyMap<string, BoardLabelTextFormat>) {
  const families = new Set<BoardRichTextFontFamily>();
  for (const { label } of formats.values()) {
    if (label.defaults?.family) families.add(label.defaults.family);
    for (const run of label.runs ?? []) if (run.family) families.add(run.family);
  }
  const faces = await Promise.all([...families].flatMap(family => Object.entries(svgFontFiles[family]).map(async ([style, name]) => {
    const response = await fetch(`/fonts/${name}`, { mode: 'same-origin', redirect: 'error' });
    if (!response.ok) throw new Error(t('Une police du tableau est indisponible pour l’export SVG.'));
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length < 4 || bytes.length > 256 * 1024 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'wOF2') {
      throw new Error(t('Une police du tableau est invalide pour l’export SVG.'));
    }
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 32_768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32_768));
    return `@font-face{font-family:"${boardRichTextFontFamilies[family]}";font-style:${style};font-weight:100 900;src:url(data:font/woff2;base64,${btoa(binary)}) format("woff2");}`;
  })));
  return faces.length ? `<style>${faces.join('')}</style>` : '';
}

export async function renderRichBoardSvg(objects: BoardObject[], options: BoardSvgOptions = {}, formats?: ReadonlyMap<string, BoardLabelTextFormat>) {
  const shown = options.visible ? objects.filter(options.visible) : objects;
  await loadPlacedIcons(shown);
  const cells = tableFontFormats(shown);
  for (const { id } of shown) for (const [place, format] of options.tableWords?.get(id) ?? []) cells.set(`${id}:${place}`, format);
  if (!formats?.size && !cells.size) return renderBoardSvg(objects, options);
  const available = new Map<string, BoardLabelTextFormat>();
  for (const object of objects) {
    if (!isEditableRichTextLabelType(object.type, true) || options.visible?.(object) === false) continue;
    const format = formats?.get(object.id);
    if (format && format.label.basis === normalizeBoardRichTextLines(object.text ?? '')) available.set(object.id, format);
  }
  if (!available.size && !cells.size) return renderBoardSvg(objects, options);
  const used = new Map([...available, ...cells]);
  const [fonts] = await Promise.all([inlineSvgFonts(used), preloadRichCanvasFonts(used)]);
  clearRichCanvasLayouts();
  return serializeBoardSvg(objects, options, available, fonts);
}

export function renderBoardSvg(objects: BoardObject[], options: BoardSvgOptions = {}): Blob {
  return serializeBoardSvg(objects, options);
}

function serializeBoardSvg(objects: BoardObject[], { area, referenceScene = objects, textBackgrounds, tagColors, visible, lanes, tableWords }: BoardSvgOptions,
  formats?: ReadonlyMap<string, BoardLabelTextFormat>, fonts = ''): Blob {
  if (area && (![area.x, area.y, area.w, area.h].every(Number.isFinite) || area.w <= 0 || area.h <= 0)) {
    throw new Error(t('La zone à exporter en SVG est invalide.'));
  }
  let left = objects.length ? Infinity : 0;
  let top = left;
  let right = objects.length ? -Infinity : 640;
  let bottom = objects.length ? -Infinity : 360;
  const definitions: string[] = [];
  let totalLength = 0;
  const limitError = t('L’export SVG dépasse 32 Mio. Réduisez le contenu du tableau.');
  function bounded(markup: string) {
    totalLength += markup.length;
    if (totalLength > maxBytes) throw new Error(limitError);
    return markup;
  }
  const scene: Scene = {
    include: ({ x, y, w, h }) => {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + w);
      bottom = Math.max(bottom, y + h);
    },
    clip: (box, outline) => {
      const id = `board-clip-${definitions.length}`;
      const shape = outline === 'ellipse'
        ? `<ellipse cx="${n(box.x + box.w / 2)}" cy="${n(box.y + box.h / 2)}" rx="${n(box.w / 2)}" ry="${n(box.h / 2)}"/>`
        : `<rect ${rect(box, outline)}/>`;
      definitions.push(bounded(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse">${shape}</clipPath>`));
      return `url(#${id})`;
    },
    measure: typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'),
    hasShadow: false,
    paper: { surface: '#ffffff' },
    tagColors,
    tableWords,
  };
  const index = new Map(referenceScene.map(object => [object.id, object]));
  const branches = deriveMindMapBranches(objects).map(branch => ({ ...branch, layer: Number.MIN_SAFE_INTEGER }));
  const drawn = [...objects, ...branches];
  const ordered = lanesLast(orderObjects(visible ? drawn.filter(visible) : drawn), lanes);
  if (fonts) definitions.push(bounded(fonts));
  // Seules les zones dessinées comptent : un texte exporté sans la sienne se lit sur le fond de l’image.
  const areas = paintedAreas(objects);
  const content = ordered.map(object => {
    scene.paper = paperUnder(object, areas, { surface: '#ffffff' });
    const angle = shapeRotationDegrees(object);
    const dynamic = object.type === 'table' ? exportedTable(object, lanes) : undefined;
    if (dynamic) {
      scene.include(dynamic.box);
      return bounded((dynamic.lanes ? '' : drawObject(scene, object, index)) + tableMarks(dynamic, paperUnderName(object, areas, { surface: '#ffffff' }), object.opacity));
    }
    const format = formats?.get(object.id);
    const background = object.type === 'text' ? textBackgrounds?.get(object.id) : undefined;
    const explicitBackground = isTextBackgroundColor(background) ? background : undefined;
    if (!angle) return bounded(drawObject(scene, object, index, format, explicitBackground));
    const scoped = { ...scene, include: (box: Box) => scene.include(rotatedShapeBounds(object, box)) };
    const markup = drawObject(scoped, object, index, format, explicitBackground);
    scene.hasShadow ||= scoped.hasShadow;
    return bounded(`<g transform="rotate(${n(angle)} ${n(object.x + object.w / 2)} ${n(object.y + object.h / 2)})">${markup}</g>`);
  });
  if (scene.hasShadow) {
    definitions.push('<filter id="board-shadow" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="5" stdDeviation="6.5" flood-color="#343654" flood-opacity="0.098"/></filter>');
  }
  const box = area ?? { x: left - 32, y: top - 32, w: right - left + 64, h: bottom - top + 64 };
  const scale = Math.min(1, 4096 / Math.max(box.w, box.h));
  const header = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n(Math.max(1, box.w * scale))}" height="${n(Math.max(1, box.h * scale))}" viewBox="${n(box.x)} ${n(box.y)} ${n(box.w)} ${n(box.h)}"${area ? ' overflow="hidden"' : ''} stroke-linecap="round" stroke-linejoin="round">`;
  const svg = new Blob([header, '<defs>', ...definitions, '</defs>', `<rect ${rect(box)} fill="#fff"/>`, ...content.map(portableMarkup), '</svg>'], { type: 'image/svg+xml' });
  if (svg.size > maxBytes) throw new Error(limitError);
  return svg;
}
