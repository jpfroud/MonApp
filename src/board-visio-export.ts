import { shownFigure, shownTip } from '../server/drawing-looks.mjs';
import { strToU8, zipSync } from 'fflate';
import { connectionEndpoints, connectionGeometry, connectionLabelFontSize, connectionPairKey, connectionPointAt, connectionStyle } from './connection-line.ts';
import { readsRightToLeft } from './bidi.ts';
import { canvasInk, objectBodyFill, orderObjects, textStyle } from './canvas-object-style.ts';
import type { BoardObject, Point } from './model';
import { shapeLabelArea, shapeLabelInset } from './shape-geometry.ts';
import { t } from './i18n/text.ts';

const visio = 'http://schemas.microsoft.com/office/visio/2011/1/core';
const opc = 'http://schemas.openxmlformats.org/package/2006';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rel = 'http://schemas.microsoft.com/visio/2010/relationships';
const mime = 'application/vnd.ms-visio';
const namespace = `xmlns="${visio}" xmlns:r="${office}" xml:space="preserve"`;
const selectionLimit = 199;
const partByteLimit = 512 * 1024;
const unitsPerInch = 96;
const margin = 96;

type NodeKind = 'rectangle' | 'rounded-rectangle' | 'diamond' | 'ellipse';
type Shape = { id: number; object: BoardObject; kind: NodeKind; ports: Point[] };
type Port = { shape: Shape; row: number; point: Point };
/** `route` : le tracé coudé, de bout en bout, et la place de son libellé. */
type Edge = { from: Port; to: Port; route?: { points: readonly Point[]; label: Point } };

const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\r', '&#13;');

function number(value: number) {
  return Number(value.toFixed(9)).toString();
}

function cell(name: string, value: string | number, formula?: string) {
  return `<Cell N="${name}" V="${typeof value === 'number' ? number(value) : value}"${formula ? ` F="${formula}"` : ''}/>`;
}

function color(value: string) {
  if (value === 'transparent') return { rgb: '#000000', alpha: 0 };
  if (/^#[0-9a-f]{3}$/iu.test(value)) value = '#' + [...value.slice(1)].map(char => char + char).join('');
  if (!/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(value)) {
    throw new Error(t('Une couleur de la sélection ne peut pas être écrite dans ce dessin Visio.'));
  }
  return { rgb: value.slice(0, 7), alpha: value.length === 9 ? Number.parseInt(value.slice(7), 16) / 255 : 1 };
}

function lineFormat(object: BoardObject, connector: boolean) {
  const stroke = color(object.stroke ?? object.color ?? '#8065e9');
  const width = object.strokeWidth ?? (connector ? 2.5 : 1.8);
  if (!Number.isFinite(width) || width < 0) throw new Error(t('L’épaisseur du trait est invalide.'));
  return cell('LinePattern', Number(width > 0 && stroke.alpha > 0)) + cell('LineColor', stroke.rgb)
    + cell('LineColorTrans', 1 - stroke.alpha * (object.opacity ?? 1)) + cell('LineWeight', width / unitsPerInch);
}

function label(object: BoardObject, connector: boolean) {
  const text = object.text ?? '';
  if (!text) return { format: '', content: '' };
  if (text.length > 8192 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u.test(text)) {
    throw new Error(t('Un libellé dépasse la taille permise ou contient un caractère interdit en XML.'));
  }
  // The text is never interpolated into a formula, a relationship or an attribute.
  const style = textStyle(object);
  const ink = color(connector ? canvasInk : style.textColor);
  const size = connector ? connectionLabelFontSize : style.fontSize;
  const align = connector ? 1 : style.textAlign === 'right' ? 2 : style.textAlign === 'center' ? 1 : 0;
  // Un paragraphe par ligne, chacun dans son sens, dès qu’une ligne se lit de droite à gauche.
  const lines = text.split(/\r\n?|\n/u);
  const paragraphs = lines.some(readsRightToLeft) ? lines.map(readsRightToLeft) : [false];
  return {
    format: `<Section N="Character"><Row IX="0">${cell('Size', size / unitsPerInch)}${cell('Color', ink.rgb)}${cell('ColorTrans', 1 - ink.alpha * (object.opacity ?? 1))}${cell('Style', connector ? 1 : Number(style.fontWeight >= 700) + 2 * Number(style.fontStyle === 'italic'))}</Row></Section>`
      + `<Section N="Paragraph">${paragraphs.map((rtl, index) => `<Row IX="${index}">${cell('HorzAlign', rtl && !align && !object.textAlign ? 2 : align)}${rtl ? cell('Flags', 1) : ''}</Row>`).join('')}</Section>`,
    content: `<Text><cp IX="0"/>${paragraphs.length < 2 ? `<pp IX="0"/>${escaped(text)}` : lines.map((line, index) => `<pp IX="${index}"/>${escaped(line)}`).join('\n')}</Text>`,
  };
}

function shapeKind(object: BoardObject): NodeKind {
  const kind = shownFigure(object) ?? object.shape ?? (object.type === 'ellipse' ? 'ellipse' : 'rounded-rectangle');
  if ((object.type === 'rect' || object.type === 'ellipse')
    && (kind === 'rectangle' || kind === 'rounded-rectangle' || kind === 'diamond' || kind === 'ellipse')) return kind;
  throw new Error(t('Sélectionnez des rectangles, rectangles arrondis, losanges, ellipses et connecteurs compatibles.'));
}

function axis(name: string, dimension: 'Width' | 'Height', length: number, ratio: number) {
  return cell(name, length * ratio, ratio === 0 ? undefined : ratio === 1 ? dimension : `${dimension}*${number(ratio)}`);
}

function shapeGeometry(shape: Shape, w: number, h: number) {
  const { kind } = shape;
  const x = (ratio: number, name = 'X') => axis(name, 'Width', w, ratio);
  const y = (ratio: number, name = 'Y') => axis(name, 'Height', h, ratio);
  if (kind === 'ellipse') {
    return `<Row T="Ellipse" IX="1">${x(0.5)}${y(0.5)}${x(1, 'A')}${y(0.5, 'B')}${x(0.5, 'C')}${y(1, 'D')}</Row>`;
  }
  const vertices = kind === 'diamond' ? [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5], [0.5, 0]]
    : [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  return vertices.map(([rx, ry], index) => `<Row T="${index ? 'LineTo' : 'MoveTo'}" IX="${index + 1}">${x(rx)}${y(ry)}</Row>`).join('');
}

function roundedGeometry(w: number, h: number, r: number) {
  const corner = 1 - Math.SQRT1_2;
  const coordinate = (name: string, dimension: 'Width' | 'Height', length: number, far: number, inset: number) => {
    if (inset === 0) return axis(name, dimension, length, far);
    // hors traduction : formules du dessin Visio.
    const by = inset === 1 ? 'User.CornerRadius' : `User.CornerRadius*${number(inset)}`;
    return cell(name, far ? length - r * inset : r * inset, far ? `${dimension}-${by}` : by);
  };
  const vertices = [
    [0, 1, 0, 0], [1, 1, 0, 0], [1, 0, 0, 1, 1, 0],
    [1, 0, 1, 1], [1, 1, 1, 0, 1, 1],
    [0, 1, 1, 0], [0, 0, 1, 1, 0, 1],
    [0, 0, 0, 1], [0, 1, 0, 0, 0, 0],
  ];
  return vertices.map(([farX, insetX, farY, insetY, centerX, centerY], index) => {
    const curved = centerX !== undefined;
    const end = coordinate('X', 'Width', w, farX, insetX) + coordinate('Y', 'Height', h, farY, insetY);
    const control = curved ? coordinate('A', 'Width', w, centerX, corner) + coordinate('B', 'Height', h, centerY, corner)
    + cell('C', 0) + cell('D', 1) : '';
    return `<Row T="${curved ? 'EllipticalArcTo' : index ? 'LineTo' : 'MoveTo'}" IX="${index + 1}">${end}${control}</Row>`;
  }).join('');
}

/** Cadre du texte dans sa forme, comme à l’écran : sans lui, un losange écrit hors de son trait. */
function textFrame(object: BoardObject, w: number, h: number) {
  const area = shapeLabelArea(object);
  const inset = shapeLabelInset(area, 15) / unitsPerInch;
  const width = area.box.w / object.w;
  const height = area.box.h / object.h;
  const x = (area.box.x - object.x) / object.w + width / 2;
  const y = 1 - (area.box.y - object.y) / object.h - height / 2;
  return axis('TxtPinX', 'Width', w, x) + axis('TxtPinY', 'Height', h, y) + axis('TxtWidth', 'Width', w, width) + axis('TxtHeight', 'Height', h, height)
    + cell('TxtLocPinX', w * width / 2, 'TxtWidth*0.5') + cell('TxtLocPinY', h * height / 2, 'TxtHeight*0.5')
    + ['LeftMargin', 'RightMargin', 'TopMargin', 'BottomMargin'].map(name => cell(name, inset)).join('') + cell('VerticalAlign', 1);
}

/** Les branches d’une carte mentale, que ses nœuds seuls décrivent, en liens que Visio garde attachés. */
function withBranches(selection: readonly BoardObject[]) {
  const byId = new Map(selection.map(object => [object.id, object]));
  const linked = new Set(selection.flatMap(({ type, fromId, toId }) => type === 'connector' && fromId && toId ? [connectionPairKey(fromId, toId)] : []));
  return [...selection, ...selection.flatMap((node): BoardObject[] => {
    const parent = byId.get(node.mindMapParentId ?? '');
    return !parent || linked.has(connectionPairKey(parent.id, node.id)) ? [] : [{ id: `branch:${node.id}`, type: 'connector', x: 0, y: 0, w: 0, h: 0,
      fromId: parent.id, toId: node.id, lineRoute: 'straight', lineStartArrow: 'none', lineEndArrow: 'none', ...(node.stroke && { stroke: node.stroke }) }];
  })];
}

function emitNode(shape: Shape, movePoint: (point: Point) => Point) {
  const { id, object, kind, ports } = shape;
  const w = object.w / unitsPerInch;
  const h = object.h / unitsPerInch;
  const pin = movePoint({ x: object.x + object.w / 2, y: object.y + object.h / 2 });
  const radius = Math.min(10 / unitsPerInch, w / 2, h / 2);
  const corners = kind === 'rounded-rectangle'
    ? '<Section N="User"><Row N="CornerRadius">' + cell('Value', radius, 'MIN(Width*0.5,Height*0.5,0.104166667 in)') + '</Row></Section>' : '';
  const geometry = corners ? roundedGeometry(w, h, radius) : shapeGeometry(shape, w, h);
  const fill = color(objectBodyFill(object));
  const text = label(object, false);
  const connectionPoints = ports.length ? `<Section N="Connection">${ports.map(({ x, y }, row) =>
    `<Row T="Connection" IX="${row}">${axis('X', 'Width', w, x)}${axis('Y', 'Height', h, y)}${cell('DirX', 0)}${cell('DirY', 0)}${cell('Type', 0)}${cell('AutoGen', 0)}</Row>`).join('')}</Section>` : '';
  return `<Shape ID="${id}" Type="Shape">` + cell('PinX', pin.x) + cell('PinY', pin.y) + cell('Width', w) + cell('Height', h)
    + cell('LocPinX', w / 2, 'Width*0.5') + cell('LocPinY', h / 2, 'Height*0.5')
    + lineFormat(object, false) + cell('FillPattern', Number(fill.alpha > 0)) + cell('FillForegnd', fill.rgb)
    + cell('FillForegndTrans', 1 - fill.alpha * (object.opacity ?? 1))
    + (text.content ? textFrame(object, w, h) : '')
    + `${corners}<Section N="Geometry" IX="0">${geometry}</Section>${connectionPoints}${text.format}${text.content}</Shape>`;
}

function endpointCell(name: 'Begin' | 'End', point: Point, port: Port) {
  // hors traduction : formule du dessin Visio.
  const sheet = `Sheet.${port.shape.id}!Connections.`;
  const formula = `PAR(PNT(${sheet}X${port.row + 1},${sheet}Y${port.row + 1}))`;
  return cell(name + 'X', point.x, formula) + cell(name + 'Y', point.y, formula);
}

/** Une part de la largeur ou de la hauteur : le tracé reste à angles droits quand Visio déplace un des deux objets. */
function along(name: string, dimension: 'Width' | 'Height', place: number, length: number) {
  return Math.abs(length) < 1e-6 ? cell(name, place) : axis(name, dimension, length, place / length);
}

/** Comme le lien dynamique de Visio : sa largeur et sa hauteur vont d’un bout à l’autre, quitte à être négatives, sans rotation. */
function emitElbow(id: number, object: BoardObject, edge: Edge, route: NonNullable<Edge['route']>, movePoint: (point: Point) => Point) {
  const { lineStartArrow, lineEndArrow } = connectionStyle(object);
  const begin = movePoint(edge.from.point);
  const end = movePoint(edge.to.point);
  const w = end.x - begin.x;
  const h = end.y - begin.y;
  const local = (point: Point) => { const { x, y } = movePoint(point); return { x: x - begin.x, y: y - begin.y }; };
  const text = label(object, true);
  const middle = local(route.label);
  const textWidth = 1.5;
  const textHeight = Math.min(1, 0.35 + (object.text?.split(/\r?\n/u).length ?? 1) * 0.2);
  const textBlock = text.content ? along('TxtPinX', 'Width', middle.x, w) + along('TxtPinY', 'Height', middle.y, h)
    + cell('TxtWidth', textWidth) + cell('TxtHeight', textHeight)
    + cell('TxtLocPinX', textWidth / 2, 'TxtWidth*0.5') + cell('TxtLocPinY', textHeight / 2, 'TxtHeight*0.5')
    + cell('VerticalAlign', 1) + cell('TextBkgnd', '#ffffff') : '';
  return `<Shape ID="${id}" Type="Shape">` + endpointCell('Begin', begin, edge.from) + endpointCell('End', end, edge.to)
    + cell('PinX', (begin.x + end.x) / 2, '(BeginX+EndX)*0.5') + cell('PinY', (begin.y + end.y) / 2, '(BeginY+EndY)*0.5')
    + cell('Width', w, 'EndX-BeginX') + cell('Height', h, 'EndY-BeginY')
    + cell('LocPinX', w / 2, 'Width*0.5') + cell('LocPinY', h / 2, 'Height*0.5') + cell('Angle', 0)
    + textBlock + lineFormat(object, true) + cell('FillPattern', 0) + cell('BeginArrow', Number(lineStartArrow === 'arrow'))
    + cell('EndArrow', Number(lineEndArrow === 'arrow'))
    + `<Section N="Geometry" IX="0">${cell('NoFill', 1)}${route.points.map((point, index) => {
      const { x, y } = local(point);
      return `<Row T="${index ? 'LineTo' : 'MoveTo'}" IX="${index + 1}">${along('X', 'Width', x, w)}${along('Y', 'Height', y, h)}</Row>`;
    }).join('')}</Section>${text.format}${text.content}</Shape>`;
}

function emitEdge(id: number, object: BoardObject, edge: Edge, movePoint: (point: Point) => Point) {
  if (edge.route) return emitElbow(id, object, edge, edge.route, movePoint);
  const { lineStartArrow, lineEndArrow } = connectionStyle(object);
  const begin = movePoint(edge.from.point);
  const end = movePoint(edge.to.point);
  const w = Math.hypot(end.x - begin.x, end.y - begin.y);
  const angle = Math.atan2(end.y - begin.y, end.x - begin.x);
  const text = label(object, true);
  const textWidth = Math.max(0.75, Math.min(2.7, w));
  const textHeight = Math.min(1, 0.35 + (object.text?.split(/\r?\n/u).length ?? 1) * 0.2);
  const textBlock = text.content ? cell('TxtPinX', w / 2, 'Width*0.5') + cell('TxtPinY', 0)
    + cell('TxtWidth', textWidth, 'MAX(0.75 in,MIN(2.7 in,Width))') + cell('TxtHeight', textHeight)
    + cell('TxtLocPinX', textWidth / 2, 'TxtWidth*0.5') + cell('TxtLocPinY', textHeight / 2, 'TxtHeight*0.5')
    + cell('TxtAngle', -angle, '-Angle') + cell('VerticalAlign', 1) + cell('TextBkgnd', '#ffffff') : '';
  return `<Shape ID="${id}" Type="Shape">` + endpointCell('Begin', begin, edge.from) + endpointCell('End', end, edge.to)
    + cell('PinX', (begin.x + end.x) / 2, '(BeginX+EndX)*0.5') + cell('PinY', (begin.y + end.y) / 2, '(BeginY+EndY)*0.5')
    + cell('Width', w, 'SQRT((EndX-BeginX)^2+(EndY-BeginY)^2)') + cell('Height', 0)
    + cell('LocPinX', w / 2, 'Width*0.5') + cell('LocPinY', 0) + cell('Angle', angle, 'ATAN2(EndY-BeginY,EndX-BeginX)')
    + textBlock + lineFormat(object, true) + cell('FillPattern', 0) + cell('BeginArrow', Number(lineStartArrow === 'arrow'))
    + cell('EndArrow', Number(lineEndArrow === 'arrow'))
    + `<Section N="Geometry" IX="0">${cell('NoFill', 1)}<Row T="MoveTo" IX="1">${cell('X', 0)}${cell('Y', 0)}</Row>`
    + `<Row T="LineTo" IX="2">${cell('X', w, 'Width')}${cell('Y', 0)}</Row></Section>${text.format}${text.content}</Shape>`;
}

function connect(id: number, port: Port, end: boolean) {
  return `<Connect FromSheet="${id}" FromCell="${end ? 'EndX' : 'BeginX'}" FromPart="${end ? 12 : 9}" ToSheet="${port.shape.id}" ToCell="Connections.X${port.row + 1}" ToPart="${100 + port.row}"/>`;
}

function attach(shape: Shape, point: Point): Port {
  const { x, y, w, h } = shape.object;
  const port = { x: (point.x - x) / w, y: (y + h - point.y) / h };
  let row = shape.ports.findIndex(entry => Math.abs(entry.x - port.x) < 1e-8 && Math.abs(entry.y - port.y) < 1e-8);
  if (row === -1) row = shape.ports.push(port) - 1;
  return { shape, point, row };
}

function pageXml(selection: readonly BoardObject[]) {
  if (!selection.length || selection.length > selectionLimit) {
    throw new Error(t('Sélectionnez entre 1 et {selectionLimit} éléments pour l’export Visio.', { selectionLimit }));
  }
  const ordered = orderObjects(withBranches(selection));
  const ids = new Map(ordered.map((object, index) => [object.id, index + 1]));
  if (ids.size !== ordered.length) throw new Error(t('La sélection contient un objet en double.'));
  const nodes = new Map<string, Shape>();
  for (const object of ordered) {
    if (object.groupId || object.rotation || object.cardDependency || object.attachmentId
      || !Number.isFinite(object.opacity ?? 1) || (object.opacity ?? 1) <= 0 || (object.opacity ?? 1) > 1) {
      throw new Error(t('Les groupes, rotations, objets invisibles et liaisons spécialisées ne sont pas pris en charge par cet export Visio.'));
    }
    if (object.type === 'connector') continue;
    const kind = shapeKind(object);
    if (![object.x, object.y, object.w, object.h].every(Number.isFinite) || object.w < 1 || object.h < 1) {
      throw new Error(t('Les dimensions d’une forme sont invalides pour cet export Visio.'));
    }
    nodes.set(object.id, { id: ids.get(object.id)!, object, kind, ports: [] });
  }

  const bounds = [...nodes.values()].map(({ object }) => object);
  const x = Math.min(...bounds.map(object => object.x)) - margin;
  const y = Math.max(...bounds.map(object => object.y + object.h)) + margin;
  const w = (Math.max(...bounds.map(object => object.x + object.w)) + margin - x) / unitsPerInch;
  const h = (y - Math.min(...bounds.map(object => object.y)) + margin) / unitsPerInch;
  const movePoint = (point: Point) => ({ x: (point.x - x) / unitsPerInch, y: (y - point.y) / unitsPerInch });
  const nodeObjects = new Map([...nodes].map(([key, { object }]) => [key, object]));
  const edges = new Map<string, Edge>();
  const pairs = new Set<string>();
  for (const object of ordered) {
    if (object.type !== 'connector') continue;
    const from = nodes.get(object.fromId ?? '');
    const to = nodes.get(object.toId ?? '');
    if (!from || !to) throw new Error(t('Sélectionnez aussi les deux formes reliées par chaque connecteur.'));
    const { lineRoute, linePattern, lineStartArrow, lineEndArrow } = connectionStyle(object);
    const pair = connectionPairKey(from.object.id, to.object.id);
    if (from === to || pairs.has(pair) || lineRoute === 'curve' || linePattern !== 'solid'
      || shownTip(object, 'start') || shownTip(object, 'end') || !['none', 'arrow'].includes(lineStartArrow) || !['none', 'arrow'].includes(lineEndArrow)) {
      throw new Error(t('Cet export Visio accepte un seul connecteur plein, droit ou coudé, par paire de formes, sans boucle.'));
    }
    if (object.lineAnchors === 'outline' && [from, to].some(shape => shape.object.type === 'ellipse' && shape.kind !== 'ellipse')) {
      throw new Error(t('Un connecteur vise le contour d’une ellipse dont la forme a été convertie.'));
    }
    const geometry = lineRoute === 'elbow' ? connectionGeometry(object, nodeObjects) : undefined;
    const [start, end] = geometry ? [geometry.start, geometry.end] : connectionEndpoints(object, nodeObjects);
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (!Number.isFinite(length) || length < 0.1 || length <= 9 && (lineStartArrow === 'arrow' || lineEndArrow === 'arrow')) {
      throw new Error(t('Écartez les formes pour que chaque connecteur soit suffisamment long.'));
    }
    pairs.add(pair);
    const points = geometry?.path.points.filter((point, index, all) => !index || Math.hypot(point.x - all[index - 1].x, point.y - all[index - 1].y) > 0.01);
    edges.set(object.id, { from: attach(from, start), to: attach(to, end),
      ...(geometry && points && points.length > 2 && { route: { points, label: geometry.labelCenter ?? connectionPointAt(geometry, 0.5) } }) });
  }
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || w > 128 || h > 128) {
    throw new Error(t('La sélection est trop étendue pour tenir sur une page Visio.'));
  }
  const shapes = ordered.map(object => {
    const edge = edges.get(object.id);
    return edge ? emitEdge(ids.get(object.id)!, object, edge, movePoint) : emitNode(nodes.get(object.id)!, movePoint);
  });
  const connects = [...edges].map(([id, edge]) => connect(ids.get(id)!, edge.from, false) + connect(ids.get(id)!, edge.to, true));
  return { w, h, content: `<PageContents ${namespace}><Shapes>${shapes.join('')}</Shapes>${connects.length ? `<Connects>${connects.join('')}</Connects>` : ''}</PageContents>` };
}

export const visioExportMime = `${mime}.drawing`;

export function boardSelectionVisio(selection: readonly BoardObject[]) {
  const document = 'visio/document.xml';
  const pages = 'visio/pages/pages.xml';
  const page = 'visio/pages/page1.xml';
  const drawing = pageXml(selection);
  const xml = (value: string) => strToU8('<?xml version="1.0" encoding="UTF-8"?>' + value);
  const contentType = (path: string, suffix: string) => `<Override PartName="/${path}" ContentType="${mime}.${suffix}+xml"/>`;
  const relation = (kind: string, target: string) => `<Relationships xmlns="${opc}/relationships"><Relationship Id="rId1" Type="${rel}/${kind}" Target="${target}"/></Relationships>`;
  const contents = xml(drawing.content);
  if (contents.byteLength > partByteLimit) throw new Error(t('Le contenu de la page dépasse la taille permise pour cet export Visio.'));
  return zipSync({
    '[Content_Types].xml': xml(`<Types xmlns="${opc}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${contentType(document, 'drawing.main')}${contentType(pages, 'pages')}${contentType(page, 'page')}</Types>`),
    '_rels/.rels': xml(relation('document', document)),
    [document]: xml(`<VisioDocument ${namespace}/>`),
    'visio/_rels/document.xml.rels': xml(relation('pages', 'pages/pages.xml')),
    [pages]: xml(`<Pages ${namespace}><Page ID="0" Name="${escaped(t('Sélection'))}" NameU="Selection"><PageSheet>${cell('PageWidth', drawing.w)}${cell('PageHeight', drawing.h)}</PageSheet><Rel r:id="rId1"/></Page></Pages>`),
    'visio/pages/_rels/pages.xml.rels': xml(relation('page', 'page1.xml')),
    [page]: contents,
  }, { level: 0, mtime: new Date(2020, 0, 1) });
}
