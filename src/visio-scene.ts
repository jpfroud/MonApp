import type { BoardObject, Point } from './model';
import { readOfficeArchive } from './office-package-xml';
import { openOfficePackage } from './pptx-package';
import { visioImageReader } from './visio-images';
import { t } from './i18n/text.ts';

const visioNamespaces = new Set([
  'http://schemas.microsoft.com/office/visio/2011/1/core',
  'http://schemas.microsoft.com/office/visio/2012/main',
]);
const visioRelations = 'http://schemas.microsoft.com/visio/2010/relationships';
const officeRelations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const drawingMime = 'application/vnd.ms-visio.drawing.main+xml';
const pageLimit = 30;
const frameChildLimit = 199;
const objectLimit = 512;
const textLimit = 8192;
const extentLimit = 1_000_000;
const sceneLimit = 14 * 1024 ** 2;
const encoder = new TextEncoder();

type Archive = ReturnType<typeof readOfficeArchive>;
type Bounds = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type Cells = ReadonlyMap<string, Element>;
type Shape = {
  id: number;
  layer: number;
  approximate: boolean;
  text?: string;
  fill?: string;
  stroke?: string;
};
type Box = Shape & Bounds & { type: 'rect' | 'text'; shape?: 'rectangle' | 'ellipse' | 'diamond' };
type Image = Shape & Bounds & { type: 'image'; url: string };
type Line = Shape & {
  type: 'line';
  start: Point;
  end: Point;
  from?: number;
  to?: number;
  lineStartArrow: 'arrow' | 'none';
  lineEndArrow: 'arrow' | 'none';
};
type Page = { title: string; w: number; h: number; shapes: Array<Box | Image | Line> };

function invalid(message = t('La structure de ce dessin Visio est invalide.')): never {
  throw new Error(message);
}

function children(element: Element | undefined, name: string): Element[] {
  return Array.from(element?.children ?? []).filter(node => node.namespaceURI === element?.namespaceURI && node.localName === name);
}

function child(element: Element | undefined, name: string): Element | undefined {
  const list = children(element, name);
  if (list.length > 1) invalid();
  return list[0];
}

function singleRelation(archive: Archive, part: string, kind: string, required = true): string | undefined {
  const found = [...archive.relationsFor(part).values()].filter(relation => relation.kind === kind);
  if (found.length > 1 || required && !found.length) invalid(t('Une relation Visio requise est manquante ou en double.'));
  return found[0]?.target;
}

function relatedPart(archive: Archive, part: string, node: Element, kind: string): string {
  const id = child(node, 'Rel')?.getAttributeNS(officeRelations, 'id');
  const relation = id ? archive.relationsFor(part).get(id) : undefined;
  if (!relation || relation.kind !== kind) invalid(t('Une page ou un maître Visio a une relation invalide.'));
  return relation.target;
}

function readPart(archive: Archive, path: string, content: string, rootName: string, namespace?: string): Element {
  if (archive.contentType(path) !== content) invalid(t('Un type de partie Visio est inattendu.'));
  const root = archive.read(path);
  if (!root.namespaceURI || !visioNamespaces.has(root.namespaceURI) || namespace && root.namespaceURI !== namespace || root.localName !== rootName) invalid();
  return root;
}

function unsigned(raw: string | null | undefined): number | undefined {
  if (raw == null || !/^\d{1,10}$/u.test(raw)) return undefined;
  const value = Number(raw);
  return value <= 0xffff_ffff ? value : undefined;
}

function idOf(node: Element, key = 'ID') {
  return unsigned(node.getAttribute(key)) ?? invalid(t('Un identifiant Visio est invalide.'));
}

/** Cellules déjà lues : un maître sert à des milliers de formes. */
const knownCells = new WeakMap<Element, Cells>();

function sheetCells(sheet: Element | undefined): Cells {
  const known = sheet && knownCells.get(sheet);
  if (known) return known;
  const cells = new Map<string, Element>();
  for (const cell of children(sheet, 'Cell')) {
    const key = cell.getAttribute('N');
    if (!key || cells.has(key)) invalid(t('Une cellule Visio est sans nom ou en double.'));
    cells.set(key, cell);
  }
  if (sheet) knownCells.set(sheet, cells);
  return cells;
}

function raw(cells: Cells, name: string) {
  const cell = cells.get(name);
  return cell?.hasAttribute('E') ? undefined : cell?.getAttribute('V')?.trim();
}

function number(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.length > 40 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && Math.abs(value) <= extentLimit ? value : undefined;
}

function flag(raw: string | undefined | null) {
  if (raw == null || raw === '0' || raw === 'false') return false;
  return true;
}

function missingCachedValue(cells: Cells, name: string) {
  return cells.has(name) && raw(cells, name) === undefined;
}

function cellSource(local: Cells, inherited: Cells, name: string) {
  return !local.has(name) || missingCachedValue(local, name) && local.get(name)?.getAttribute('F') === 'Inh'
    ? inherited : local;
}

const knownGeometry = new WeakMap<Element, { sections: Element[]; byIndex: Map<string, Element> }>();

/** Sections de géométrie, dans l’ordre et par numéro ; la première d’un numéro l’emporte. */
function geometryOf(shape: Element | undefined) {
  const known = shape && knownGeometry.get(shape);
  if (known) return known;
  const sections = children(shape, 'Section').filter(section => section.getAttribute('N') === 'Geometry');
  const byIndex = new Map<string, Element>();
  for (const section of sections) {
    const index = section.getAttribute('IX') ?? '0';
    if (!byIndex.has(index)) byIndex.set(index, section);
  }
  const geometry = { sections, byIndex };
  if (shape) knownGeometry.set(shape, geometry);
  return geometry;
}

const geometrySections = (shape: Element | undefined) => geometryOf(shape).sections;

function documentStyles(root: Element) {
  const styles = new Map<number, { cells: Cells; parent: number | undefined }>();
  for (const style of children(child(root, 'StyleSheets'), 'StyleSheet')) {
    const id = idOf(style);
    if (styles.has(id)) invalid(t('Un style Visio est en double.'));
    styles.set(id, { cells: sheetCells(style), parent: unsigned(style.getAttribute('TextStyle')) });
  }
  const defaults = styles.get(0)?.cells ?? sheetCells(undefined);
  const textVisibility = new Map<number, boolean>();
  return {
    defaults,
    hidesText(shape: Element, master: Element | undefined) {
      const start = unsigned(shape.getAttribute('TextStyle') ?? master?.getAttribute('TextStyle')) ?? 0;
      const visited = new Set<number>();
      let id = start;
      let hidden = missingCachedValue(defaults, 'HideText') || flag(raw(defaults, 'HideText'));
      while (!visited.has(id)) {
        const cached = textVisibility.get(id);
        if (cached !== undefined) { hidden = cached; break; }
        const style = styles.get(id);
        if (!style) break;
        visited.add(id);
        if (style.cells.has('HideText') && cellSource(style.cells, defaults, 'HideText') === style.cells) {
          hidden = missingCachedValue(style.cells, 'HideText') || flag(raw(style.cells, 'HideText'));
          break;
        }
        id = style.parent ?? 0;
      }
      for (const styleId of visited) textVisibility.set(styleId, hidden);
      return hidden;
    },
  };
}

function layerVisibility(pageSheet: Element | undefined) {
  const visible = new Map<number, boolean>();
  for (const layer of children(pageSheet, 'Section').filter(section => section.getAttribute('N') === 'Layer')) {
    for (const row of children(layer, 'Row')) {
      const id = idOf(row, 'IX');
      if (visible.has(id)) invalid(t('Ce dessin Visio contient des calques en double.'));
      const values = sheetCells(row);
      visible.set(id, !flag(row.getAttribute('Del')) && (!values.has('Visible')
        || ['1', 'true'].includes(raw(values, 'Visible') ?? '')));
    }
  }
  return visible;
}

function hiddenLayer(cells: Cells, layers: ReadonlyMap<number, boolean>, inherited: boolean) {
  if (missingCachedValue(cells, 'LayerMember')) return true;
  const assignment = raw(cells, 'LayerMember');
  if (assignment === undefined || assignment === '') return false;
  // A master's layer indices refer to its own list. Only page indices can establish page visibility.
  return inherited || !assignment.split(';').some(index => layers.get(unsigned(index) ?? -1) === true);
}

function label(shape: Element, concealed: boolean) {
  const element = child(shape, 'Text');
  if (!element || concealed) return { text: undefined, approximate: false };
  let text = '';
  let approximate = false;
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) text += node.nodeValue ?? '';
    if (node.nodeType === Node.ELEMENT_NODE) {
      const run = node as Element;
      if (run.namespaceURI !== shape.namespaceURI || !['cp', 'pp', 'tp'].includes(run.localName)) approximate = true;
    }
  }
  text = text.trim();
  if (text.length > textLimit) {
    text = text.slice(0, textLimit).replace(/[\ud800-\udbff]$/u, '');
    approximate = true;
  }
  return { text: text || undefined, approximate };
}

function simpleGeometry(section: Element | undefined, w: number, h: number): Box['shape'] {
  if (!section || !(w > 0 && h > 0)) return undefined;
  const rows = children(section, 'Row').filter(row => !flag(row.getAttribute('Del')));
  if (rows.length === 1 && rows[0].getAttribute('T') === 'Ellipse') {
    const cells = sheetCells(rows[0]);
    const [x, y, a, b, c, d] = ['X', 'Y', 'A', 'B', 'C', 'D'].map(key => number(raw(cells, key)));
    if (x === undefined || y === undefined || a === undefined || b === undefined || c === undefined || d === undefined) return undefined;
    if (Math.abs((x / w) - 0.5) > 1e-5 || Math.abs((y / h) - 0.5) > 1e-5) return undefined;
    const first = { x: (a - x) / w, y: (b - y) / h };
    const second = { x: (c - x) / w, y: (d - y) / h };
    const isHorizontal = (point: Point) => Math.abs(Math.abs(point.x) - 0.5) <= 1e-5 && Math.abs(point.y) <= 1e-5;
    const isVertical = (point: Point) => Math.abs(Math.abs(point.y) - 0.5) <= 1e-5 && Math.abs(point.x) <= 1e-5;
    return isHorizontal(first) && isVertical(second) || isVertical(first) && isHorizontal(second) ? 'ellipse' : undefined;
  }
  if (rows.length !== 5 || rows[0].getAttribute('T') !== 'MoveTo' || rows.slice(1).some(row => row.getAttribute('T') !== 'LineTo')) return undefined;
  const levels = [0, 0.5, 1];
  const axis = (value: number | undefined, length: number) => value === undefined ? -1
    : levels.findIndex(candidate => Math.abs(value / length - candidate) <= 0.000_01);
  const vertices = rows.map(row => {
    const cells = sheetCells(row);
    return `${axis(number(raw(cells, 'X')), w)},${axis(number(raw(cells, 'Y')), h)}`;
  });
  if (vertices[0] !== vertices[4]) return undefined;
  const shapeCycle = (cycle: string[]) => [cycle, [...cycle].reverse()].some(order => order.some((_, offset) =>
    vertices.slice(0, 4).every((vertex, index) => vertex === order[(offset + index) % 4])));
  if (shapeCycle(['0,0', '2,0', '2,2', '0,2'])) return 'rectangle';
  if (shapeCycle(['1,0', '2,1', '1,2', '0,1'])) return 'diamond';
  return undefined;
}

function masters(archive: Archive, documentPart: string, namespace: string) {
  const paths = new Map<number, string>();
  const loaded = new Map<number, Element | undefined>();
  const part = singleRelation(archive, documentPart, 'masters', false);
  if (part) {
    const root = readPart(archive, part, 'application/vnd.ms-visio.masters+xml', 'Masters', namespace);
    for (const master of children(root, 'Master')) {
      const id = idOf(master);
      if (paths.has(id)) invalid(t('Un identifiant de maître Visio est en double.'));
      paths.set(id, relatedPart(archive, part, master, 'master'));
    }
  }
  return (id: number) => {
    if (!loaded.has(id)) {
      const path = paths.get(id);
      if (!path) return undefined;
      const root = readPart(archive, path, 'application/vnd.ms-visio.master+xml', 'MasterContents', namespace);
      const shapes = children(child(root, 'Shapes'), 'Shape');
      loaded.set(id, shapes.length === 1 && isSimpleShape(shapes[0]) && !shapes[0].hasAttribute('Master') ? shapes[0] : undefined);
    }
    return loaded.get(id);
  };
}

function isSimpleShape(shape: Element) {
  return !flag(shape.getAttribute('Del')) && [null, 'Shape'].includes(shape.getAttribute('Type'))
    && !child(shape, 'Shapes') && !child(shape, 'ForeignData') && !shape.hasAttribute('MasterShape');
}

function isInside({ x, y }: Point, page: Pick<Page, 'w' | 'h'>) {
  const tolerance = Math.max(page.w, page.h) * 1e-9;
  return x >= -tolerance && y >= -tolerance && x <= page.w + tolerance && y <= page.h + tolerance;
}

function foreignBounds(element: Element, page: Page, layers: ReadonlyMap<number, boolean>,
  defaults: Cells): Bounds | undefined {
  if (flag(element.getAttribute('Del')) || element.hasAttribute('Master') || element.hasAttribute('MasterShape')
    || child(element, 'Shapes')) return undefined;
  const local = sheetCells(element);
  const layerCells = cellSource(local, defaults, 'LayerMember');
  if (hiddenLayer(layerCells, layers, layerCells !== local)) return undefined;
  const geometry = geometrySections(element);
  if (geometry.length && geometry.every(section => {
    const cells = sheetCells(section);
    const rows = children(section, 'Row');
    return flag(section.getAttribute('Del')) || missingCachedValue(cells, 'NoShow') || flag(raw(cells, 'NoShow'))
      || rows.length > 0 && rows.every(row => flag(row.getAttribute('Del')));
  })) return undefined;
  const get = (name: string) => number(raw(local, name));
  const givenOr = (name: string, fallback: number) => local.has(name) ? get(name) : fallback;
  const w = get('Width');
  const h = get('Height');
  const pinX = get('PinX');
  const pinY = get('PinY');
  if (w === undefined || h === undefined || w <= 0 || h <= 0 || pinX === undefined || pinY === undefined) return undefined;
  if (givenOr('Angle', 0) !== 0 || ['FlipX', 'FlipY'].some(name => flag(raw(local, name)) || missingCachedValue(local, name))
    || givenOr('ImgOffsetX', 0) !== 0 || givenOr('ImgOffsetY', 0) !== 0
    || givenOr('ImgWidth', w) !== w || givenOr('ImgHeight', h) !== h) return undefined;
  const locX = givenOr('LocPinX', w / 2);
  const locY = givenOr('LocPinY', h / 2);
  if (locX === undefined || locY === undefined) return undefined;
  const x = pinX - locX;
  const y = page.h - pinY + locY - h;
  if (!isInside({ x, y }, page) || !isInside({ x: x + w, y: y + h }, page)) return undefined;
  return { x, y, w, h };
}

function foreignBitmap(archive: Archive, pagePath: string, element: Element) {
  const data = child(element, 'ForeignData');
  if (data?.getAttribute('ForeignType') !== 'Bitmap') return undefined;
  const links = children(data, 'Rel');
  const id = links.length === 1 ? links[0].getAttributeNS(officeRelations, 'id') : undefined;
  const relation = id ? archive.relationsFor(pagePath).get(id) : undefined;
  if (relation?.type !== `${officeRelations}/image`) invalid(t('Une relation d’image Visio est manquante ou invalide.'));
  const path = archive.names.get(archive.partKey(relation.target));
  if (!path) invalid(t('Une partie image du dessin Visio est manquante.'));
  const type = archive.contentType(path);
  const key = archive.partKey(path);
  const extension = key.endsWith('.png') ? 'image/png' : /\.jpe?g$/u.test(key) ? 'image/jpeg' : undefined;
  if (extension && extension !== type) invalid(t('Le type d’une image du dessin Visio est incohérent.'));
  return type === 'image/png' || type === 'image/jpeg' ? { path, type } as const : undefined;
}

type VisibleGeometry = { section: Element; rows: Element[]; noFill: boolean; noLine: boolean };
/** Des milliers de formes d’un même maître ne relisent pas toutes ses sections. */
const masterVisibleGeometry = new WeakMap<Element, VisibleGeometry[]>();

function parseShape(element: Element, id: number, layer: number, page: Page, layers: ReadonlyMap<number, boolean>,
  masterShape: ReturnType<typeof masters>, styles: ReturnType<typeof documentStyles>): Box | Line | undefined {
  if (!isSimpleShape(element)) return undefined;
  const master = element.hasAttribute('Master') ? masterShape(idOf(element, 'Master')) : undefined;
  if (element.hasAttribute('Master') && !master) return undefined;
  const local = sheetCells(element);
  const inherited = sheetCells(master);
  const source = (name: string) => cellSource(local, inherited, name);
  const value = (name: string) => raw(source(name), name);
  const get = (name: string) => number(value(name));
  const layerCells = cellSource(local, cellSource(inherited, styles.defaults, 'LayerMember'), 'LayerMember');
  if (hiddenLayer(layerCells, layers, layerCells !== local)) return undefined;
  const hideText = source('HideText');
  const hidden = hideText.has('HideText') ? missingCachedValue(hideText, 'HideText') || flag(value('HideText')) : styles.hidesText(element, master);
  const userLabel = label(element, hidden);

  const localGeometry = geometrySections(element);
  const masterGeometry = geometrySections(master);
  // Even a deleted local section overrides the master's default geometry.
  const geometry = localGeometry.length ? localGeometry : masterGeometry;
  const visibleGeometry = !localGeometry.length && master && masterVisibleGeometry.get(master) || geometry.flatMap(section => {
    const values = sheetCells(section);
    const index = section.getAttribute('IX') ?? '0';
    const inheritedGeometry = localGeometry.length
      ? sheetCells(geometryOf(master).byIndex.get(index)) : values;
    const where = (name: string) => cellSource(values, inheritedGeometry, name);
    const rows = children(section, 'Row');
    if (flag(section.getAttribute('Del')) || missingCachedValue(where('NoShow'), 'NoShow') || flag(raw(where('NoShow'), 'NoShow'))
      || rows.length && !rows.some(row => !flag(row.getAttribute('Del')))) return [];
    return [{ section, rows, noFill: flag(raw(where('NoFill'), 'NoFill')), noLine: flag(raw(where('NoLine'), 'NoLine')) }];
  });
  if (!localGeometry.length && master) masterVisibleGeometry.set(master, visibleGeometry);
  const geometryVisible = geometry.length === 0 || visibleGeometry.length > 0;
  const hex = (name: string) => {
    const color = value(name);
    return color && /^#[0-9a-f]{6}$/iu.test(color) ? color : undefined;
  };
  const stroke = get('LinePattern') === 0 || visibleGeometry.length > 0 && visibleGeometry.every(section => section.noLine)
    ? 'transparent' : hex('LineColor');
  const fill = get('FillPattern') === 0 || visibleGeometry.length > 0 && visibleGeometry.every(section => section.noFill)
    ? 'transparent' : hex('FillForegnd');
  const area = { id, layer, ...userLabel, fill, stroke };

  const endpoints = ['BeginX', 'BeginY', 'EndX', 'EndY'];
  if (endpoints.some(name => local.has(name))) {
    const [bx, by, ex, ey] = endpoints.map(get);
    if (bx === undefined || by === undefined || ex === undefined || ey === undefined || !geometryVisible) return undefined;
    const start = { x: bx, y: page.h - by };
    const end = { x: ex, y: page.h - ey };
    if (!isInside(start, page) || !isInside(end, page) || (bx === ex && by === ey)) return undefined;
    const startArrow = get('BeginArrow') ?? 0;
    const endArrow = get('EndArrow') ?? 0;
    if (stroke === 'transparent' && !userLabel.text) return undefined;
    return { ...area, type: 'line', start, end, lineStartArrow: startArrow > 0 ? 'arrow' : 'none', lineEndArrow: endArrow > 0 ? 'arrow' : 'none',
      approximate: area.approximate || startArrow > 1 || endArrow > 1 || (get('LinePattern') ?? 1) > 1
        || visibleGeometry.length > 1 || visibleGeometry.some(({ rows }) => rows.length > 0
          && (rows.length !== 2 || rows[0].getAttribute('T') !== 'MoveTo' || rows[1].getAttribute('T') !== 'LineTo')) };
  }

  const w = get('Width');
  const h = get('Height');
  const pinX = number(raw(local, 'PinX'));
  const pinY = number(raw(local, 'PinY'));
  if (w === undefined || h === undefined || w <= 0 || h <= 0 || pinX === undefined || pinY === undefined) return undefined;
  if (source('Angle').has('Angle') && get('Angle') !== 0 || flag(value('FlipX')) || flag(value('FlipY'))
    || missingCachedValue(source('FlipX'), 'FlipX') || missingCachedValue(source('FlipY'), 'FlipY')) return undefined;
  const locPin = (pin: 'LocPinX' | 'LocPinY', dimension: 'Width' | 'Height', length: number) => {
    const localPin = number(raw(local, pin));
    const masterLength = number(raw(inherited, dimension));
    const masterPin = number(raw(inherited, pin));
    return localPin ?? (masterLength && masterPin !== undefined ? masterPin * length / masterLength : length / 2);
  };
  const x = pinX - locPin('LocPinX', 'Width', w);
  const y = page.h - pinY + locPin('LocPinY', 'Height', h) - h;
  if (!isInside({ x, y }, page) || !isInside({ x: x + w, y: y + h }, page)) return undefined;
  const bounds = { x, y, w, h };
  const textOnly = !geometryVisible || stroke === 'transparent' && fill === 'transparent';
  if (textOnly) return userLabel.text ? { ...area, ...bounds, type: 'text' } : undefined;
  const shape = visibleGeometry.length === 1 && simpleGeometry(visibleGeometry[0].section,
    localGeometry.length ? w : number(raw(inherited, 'Width')) ?? w,
    localGeometry.length ? h : number(raw(inherited, 'Height')) ?? h) || undefined;
  return { ...area, ...bounds, type: 'rect', shape: shape ?? 'rectangle', approximate: area.approximate || !shape };
}

function connectShapes(page: Element, items: Page['shapes']) {
  const nodes = new Set(items.filter(item => item.type !== 'line').map(item => item.id));
  const lines = new Map(items.filter(item => item.type === 'line').map(item => [item.id, item]));
  const endpoints = new Map<Line, { from: Set<number | undefined>; to: Set<number | undefined> }>();
  for (const connect of children(child(page, 'Connects'), 'Connect')) {
    const source = unsigned(connect.getAttribute('FromSheet'));
    const line = source === undefined ? undefined : lines.get(source);
    if (!line) continue;
    const cell = connect.getAttribute('FromCell');
    const part = unsigned(connect.getAttribute('FromPart')) ?? 0;
    const end = cell === 'BeginX' || cell === 'BeginY' || !cell && part >= 7 && part <= 9 ? 'from'
      : cell === 'EndX' || cell === 'EndY' || !cell && part >= 10 && part <= 12 ? 'to' : undefined;
    if (!end) { line.approximate = true; continue; }
    let entry = endpoints.get(line);
    if (!entry) endpoints.set(line, entry = { from: new Set(), to: new Set() });
    entry[end].add(unsigned(connect.getAttribute('ToSheet')));
  }
  for (const [line, entry] of endpoints) {
    for (const end of ['from', 'to'] as const) {
      const candidates = entry[end];
      if (!candidates.size) continue;
      const target = candidates.values().next().value;
      if (candidates.size === 1 && target !== undefined && nodes.has(target)) line[end] = target;
      line.approximate = true;
    }
  }
}

export async function readVisioImport(bytes: Uint8Array, signal: AbortSignal, maximum = sceneLimit): Promise<{
  objects: BoardObject[]; titles: string[]; omitted: number; approximated: number;
}> {
  signal.throwIfAborted();
  const pkg = await openOfficePackage(bytes, 'Visio');
  signal.throwIfAborted();
  const archive = readOfficeArchive(pkg, {
    label: t('dessin Visio'), relationNamespaces: [visioRelations],
    activeElements: ['oleobject', 'oleobj', 'activex', 'control', 'controls', 'macro', 'vbaproject', 'webextension'],
  });
  const readImage = visioImageReader(pkg, signal, maximum);
  const documentPart = singleRelation(archive, '', 'document')!;
  const document = readPart(archive, documentPart, drawingMime, 'VisioDocument');
  const namespace = document.namespaceURI!;
  const styles = documentStyles(document);
  const pagesPart = singleRelation(archive, documentPart, 'pages')!;
  const index = readPart(archive, pagesPart, 'application/vnd.ms-visio.pages+xml', 'Pages', namespace);
  const masterShape = masters(archive, documentPart, namespace);
  const pages: Page[] = [];
  const pageIds = new Set<number>();
  const pagePaths = new Set<string>();
  let omitted = 0;
  let objectCount = 0;
  // La page reste utilisable, et « Annuler » répond, pendant la lecture d’un grand dessin.
  let resumedAt = performance.now();

  for (const [position, entry] of children(index, 'Page').entries()) {
    signal.throwIfAborted();
    const id = idOf(entry);
    const path = relatedPart(archive, pagesPart, entry, 'page');
    if (pageIds.has(id) || pagePaths.has(path)) invalid(t('Une page Visio est en double.'));
    pageIds.add(id);
    pagePaths.add(path);
    if (flag(entry.getAttribute('Background')) || entry.hasAttribute('ReviewerID')) { omitted++; continue; }
    if (pages.length === pageLimit) invalid(t('Un import Visio accepte jusqu’à {pageLimit} pages de premier plan.', { pageLimit }));
    const pageSheet = child(entry, 'PageSheet');
    const cells = sheetCells(pageSheet);
    // Visio stores length cells in inches even when their display unit U is metric.
    const w = number(raw(cells, 'PageWidth'));
    const h = number(raw(cells, 'PageHeight'));
    if (w === undefined || h === undefined || w <= 0 || h <= 0) invalid(t('Une page Visio a des dimensions manquantes ou invalides.'));
    const title = (entry.getAttribute('Name')?.trim() || entry.getAttribute('NameU')?.trim() || t('Page {number}', { number: position + 1 })).slice(0, 120)
      .replace(/[\ud800-\udbff]$/u, '');
    const root = readPart(archive, path, 'application/vnd.ms-visio.page+xml', 'PageContents', namespace);
    const page: Page = { title, w, h, shapes: [] };
    const ids = new Set<number>();
    const layers = layerVisibility(pageSheet);
    for (const [layer, element] of children(child(root, 'Shapes'), 'Shape').entries()) {
      if (performance.now() - resumedAt > 50) {
        await new Promise(resolve => { setTimeout(resolve); });
        signal.throwIfAborted();
        resumedAt = performance.now();
      }
      const shapeId = idOf(element);
      if (ids.has(shapeId)) invalid(t('Une page Visio contient des identifiants de forme en double.'));
      ids.add(shapeId);
      let item: Page['shapes'][number] | undefined;
      if (element.getAttribute('Type') === 'Foreign') {
        const bounds = foreignBounds(element, page, layers, styles.defaults);
        const target = bounds && foreignBitmap(archive, path, element);
        if (bounds && target) {
          const url = await readImage(target.path, bounds.w, bounds.h, target.type);
          if (url) item = { ...bounds, type: 'image', id: shapeId, layer: layer + 1, url, approximate: false };
        }
      } else {
        item = parseShape(element, shapeId, layer + 1, page, layers, masterShape, styles);
      }
      if (!item) { omitted += element.getElementsByTagNameNS(namespace, 'Shape').length + 1; continue; }
      if (page.shapes.length === frameChildLimit) invalid(t('Une page Visio accepte jusqu’à {frameChildLimit} formes et lignes importables.', { frameChildLimit }));
      page.shapes.push(item);
    }
    objectCount += 1 + page.shapes.length;
    if (objectCount > objectLimit) invalid(t('Un import Visio accepte jusqu’à {objectLimit} objets, zones incluses.', { objectLimit }));
    connectShapes(root, page.shapes);
    pages.push(page);
  }
  if (!pages.length) invalid(t('Ce dessin Visio ne contient aucune page de premier plan.'));

  const maxWidth = Math.max(...pages.map(page => page.w));
  const maxHeight = Math.max(...pages.map(page => page.h));
  const scale = Math.min(1280 / maxWidth, 980 / maxHeight);
  if (!Number.isFinite(scale)) invalid(t('Les dimensions du dessin Visio sont trop petites.'));
  const objects: BoardObject[] = [];
  let sceneBytes = 2;
  function add(object: BoardObject) {
    sceneBytes += encoder.encode(JSON.stringify(object)).byteLength + Number(objects.length > 0);
    if (sceneBytes > maximum) invalid(t('Les objets du dessin Visio dépassent la capacité du tableau.'));
    objects.push(object);
  }
  let approximated = 0;
  for (const [index, page] of pages.entries()) {
    signal.throwIfAborted();
    const x = 120 + (index % 3) * (maxWidth * scale + 120);
    const y = 120 + Math.floor(index / 3) * (maxHeight * scale + 120);
    const frameParentId = crypto.randomUUID();
    add({ id: frameParentId, type: 'frame', x, y, w: page.w * scale, h: page.h * scale, text: page.title, fill: '#ffffff' });
    const ids = new Map(page.shapes.map(shape => [shape.id, crypto.randomUUID()]));
    for (const item of page.shapes) {
      const area = { id: ids.get(item.id)!, frameParentId, layer: item.layer, ...(item.text && { text: item.text }),
        ...(item.stroke && { stroke: item.stroke }), ...(item.fill && { fill: item.fill }) };
      if (item.approximate) approximated++;
      if (item.type !== 'line') {
        const geometry = { x: x + item.x * scale, y: y + item.y * scale, w: item.w * scale, h: item.h * scale };
        add({ ...area, ...geometry, type: item.type,
          ...(item.type === 'image' ? { url: item.url } : item.shape && { shape: item.shape }) });
        continue;
      }
      const left = Math.min(item.start.x, item.end.x);
      const top = Math.min(item.start.y, item.end.y);
      const points = [item.start, item.end].map(point => ({ x: (point.x - left) * scale, y: (point.y - top) * scale }));
      const fromId = item.from === undefined ? undefined : ids.get(item.from);
      const toId = item.to === undefined ? undefined : ids.get(item.to);
      add({ ...area, type: fromId || toId ? 'connector' : 'line', x: x + left * scale, y: y + top * scale,
        w: Math.abs(item.start.x - item.end.x) * scale, h: Math.abs(item.start.y - item.end.y) * scale,
        points, lineAnchors: 'outline', lineStartArrow: item.lineStartArrow, lineEndArrow: item.lineEndArrow,
        ...(fromId && { fromId }), ...(toId && { toId }) });
    }
  }
  return { objects, titles: pages.map(page => page.title), omitted, approximated };
}
