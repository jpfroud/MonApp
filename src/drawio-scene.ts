import type { BoardObject, Point } from './model';
import { connectionLineBounds } from './connection-line.ts';
import { drawioImportLimits, inflateDrawioPage, readDrawioLinkedShape, readDrawioXml } from './drawio-xml.ts';
import { t } from './i18n/text.ts';

type NativeBox = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type DrawioPage = { title: string; objects: BoardObject[]; bounds: NativeBox; approximated: number };
type DrawioShape = 'ellipse' | 'rectangle' | 'rounded-rectangle' | 'diamond' | 'text';
type Style = ReadonlyMap<string, string>;
type DrawioSourceCell = { element: Element; label: string | null; linkUrl?: string };
type DrawioCell = DrawioSourceCell & { key: string; vertex: boolean; named: string; style: Style; group?: Point };
const coordinateLimit = 100_000;
const groupDepthLimit = 8;
const labelLimit = 1_024;
const padding = 48;
const pageGap = 96;
const shapes = new Map<string, DrawioShape>([
  ['rectangle', 'rectangle'], ['rect', 'rectangle'], ['roundedRectangle', 'rounded-rectangle'],
  ['ellipse', 'ellipse'], ['rhombus', 'diamond'], ['diamond', 'diamond'], ['text', 'text'],
]);
const arrowheads = new Set(['classic', 'classicThin', 'block', 'blockThin', 'open', 'openThin']);

function fail(message: string): never { throw new Error(message); }

function elementList(parent: Element, name: string) {
  const elements = Array.from(parent.children);
  if (elements.some(element => element.localName !== name)) fail(t('La structure du fichier Draw.io n’est pas prise en charge.'));
  return elements;
}

function readId(value: string | null) {
  if (!value || !/^[\p{L}\p{N}_.:-]{1,128}$/u.test(value)) fail(t('Une cellule Draw.io a un identifiant manquant ou invalide.'));
  return value;
}

function readNumber(value: string | null | undefined, limit: number, fallback?: number) {
  if (value == null) {
    if (fallback !== undefined) return fallback;
    fail(t('Une forme Draw.io ne définit pas toutes ses dimensions.'));
  }
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value) || Math.abs(Number(value)) > limit) {
    fail(t('Une coordonnée ou dimension Draw.io est invalide ou trop grande.'));
  }
  return Number(value);
}

function readStyle(value = '') {
  if (value.length > 4_096) fail(t('Un style Draw.io dépasse la taille disponible.'));
  const result = new Map<string, string>();
  let named = '';
  for (const token of value.split(';')) {
    if (!token.trim()) continue;
    const equals = token.indexOf('=');
    if (equals < 0) {
      if (named || (!shapes.has(token.trim()) && !['defaultVertex', 'defaultEdge', 'group'].includes(token.trim()))) {
        fail(t('Une forme, un groupe ou un style nommé Draw.io n’est pas pris en charge.'));
      }
      named = token.trim();
      continue;
    }
    const key = token.slice(0, equals).trim();
    if (/^(?:image|indicator|url|link|href|src|on[a-z])/iu.test(key)) fail(t('Les liens, images et contenus actifs du fichier Draw.io sont refusés.'));
    result.set(key, token.slice(equals + 1).trim());
  }
  return { named, style: result };
}

function readLabel(value: string | null, style: Style) {
  if (!value) return undefined;
  if (value.length > 4 * labelLimit) fail(t('Un libellé Draw.io dépasse la taille disponible.'));
  let text = value;
  if (style.get('html') === '1') {
    // Convert formatting to text without creating an HTML document or loading anything.
    text = text.replace(/<br\s*\/?>/giu, '\n').replace(/<\/(?:div|p)>/giu, '\n')
      .replace(/<\/?(?:div|p|b|strong|i|em|span)>/giu, '');
    if (/<\s*\/?\s*[!A-Za-z]/u.test(text)) fail(t('Un libellé HTML de Draw.io contient une balise ou un attribut non pris en charge.'));
    text = text.replace(/&(?:nbsp|lt|gt|amp|quot|apos|#\d+|#x[\da-f]+);/giu, (entity) => {
      const names: Record<string, string> = { '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'" };
      const spelling = entity.toLowerCase();
      if (Object.hasOwn(names, spelling)) return names[spelling];
      const code = spelling.startsWith('&#x') ? Number.parseInt(spelling.slice(3, -1), 16) : Number(spelling.slice(2, -1));
      return Number.isInteger(code) && code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        && code !== 0xfffe && code !== 0xffff ? String.fromCodePoint(code) : entity;
    });
  }
  if (text.length > labelLimit) fail(t('Un libellé Draw.io dépasse 1 024 caractères.'));
  return text;
}

function color(value: string | undefined) {
  if (value === 'none') return 'transparent';
  if (/^#[0-9a-f]{6}$/iu.test(value ?? '')) return value;
}

function appearance(style: Style) {
  const fill = color(style.get('fillColor'));
  const stroke = color(style.get('strokeColor'));
  const textColor = color(style.get('fontColor'));
  const fontSize = readNumber(style.get('fontSize'), 96, 17);
  const strokeWidth = readNumber(style.get('strokeWidth'), 32, 1.8);
  if (fontSize < 1 || strokeWidth < 0) fail(t('Une taille de texte ou de trait Draw.io est invalide.'));
  const opacity = readNumber(style.get('opacity'), 100, 100);
  if (opacity <= 0 || readNumber(style.get('textOpacity'), 100, 100) <= 0 || style.get('noLabel') === '1') {
    fail(t('Les formes et libellés masqués Draw.io ne sont pas pris en charge.'));
  }
  return { ...(fill && { fill }), ...(stroke && { stroke }), ...(textColor && { textColor }),
    ...(opacity !== 100 && { opacity: opacity / 100 }), fontSize, strokeWidth };
}

function geometry(element: Element, required: boolean) {
  const list = elementList(element, 'mxGeometry');
  if (list.length > 1 || required && !list.length) fail(t('Une cellule Draw.io définit une géométrie invalide.'));
  const node = list[0];
  if (node) {
    for (const option of node.children) {
      if (option.localName !== 'Array' && option.localName !== 'mxPoint') fail(t('Une géométrie Draw.io contient des éléments non pris en charge.'));
      if (option.localName === 'Array') {
        if (elementList(option, 'mxPoint').some(point => point.children.length)) fail(t('Un point de géométrie Draw.io est invalide.'));
      } else if (option.children.length) fail(t('Un point de géométrie Draw.io est invalide.'));
    }
  }
  return node;
}

function readGroup(element: Element, vertex: boolean, style: Style): Point {
  if (!vertex || style.size || element.getAttribute('value')?.trim()) {
    fail(t('Un groupe Draw.io doit être ordinaire, sans libellé ni style supplémentaire.'));
  }
  const position = geometry(element, true)!;
  const relative = position.getAttribute('relative');
  if ((relative !== null && relative !== '0') || position.children.length
    || readNumber(position.getAttribute('width'), coordinateLimit) <= 0
    || readNumber(position.getAttribute('height'), coordinateLimit) <= 0) {
    fail(t('La géométrie d’un groupe Draw.io doit être absolue et sans transformation.'));
  }
  return { x: readNumber(position.getAttribute('x'), coordinateLimit, 0), y: readNumber(position.getAttribute('y'), coordinateLimit, 0) };
}

function translatedPoint(point: Point, offset: Point): Point {
  const x = point.x + offset.x;
  const y = point.y + offset.y;
  if (Math.abs(x) > coordinateLimit || Math.abs(y) > coordinateLimit) {
    fail(t('Une coordonnée cumulée Draw.io dépasse la limite.'));
  }
  return { x, y };
}

function readVertex(id: string, { element, label, linkUrl }: DrawioSourceCell, layer: number, named: string, style: Style): BoardObject {
  const shapeName = style.get('shape') || (named && named !== 'defaultVertex' ? named : 'rectangle');
  let shape = shapes.get(shapeName);
  if (!shape) fail(t('Une forme Draw.io n’est pas prise en charge. Utilisez des rectangles, ellipses, losanges ou textes simples.'));
  if (shape === 'rectangle' && style.get('rounded') === '1') shape = 'rounded-rectangle';
  const position = geometry(element, true)!;
  if (position.getAttribute('relative') === '1' || position.children.length) fail(t('Une forme relative ou imbriquée Draw.io n’est pas prise en charge.'));
  const w = readNumber(position.getAttribute('width'), coordinateLimit);
  const h = readNumber(position.getAttribute('height'), coordinateLimit);
  if (w <= 0 || h <= 0) fail(t('Une forme Draw.io a des dimensions nulles ou négatives.'));
  const text = readLabel(label, style);
  if (linkUrl && /<\s*\/?\s*a(?:[\s/>])/iu.test(text ?? '')) fail(t('Les liens HTML dans les libellés Draw.io sont refusés.'));
  const canonical = { id, layer, x: readNumber(position.getAttribute('x'), coordinateLimit, 0), y: readNumber(position.getAttribute('y'), coordinateLimit, 0),
    w, h, ...appearance(style), ...(text !== undefined && { text }), ...(linkUrl && { linkUrl }),
    rotation: readNumber(style.get('rotation'), 360, 0) };
  return shape === 'text' ? { ...canonical, type: 'text' } : { ...canonical, type: shape === 'ellipse' ? 'ellipse' : 'rect', shape };
}

function arrow(value: string | undefined, fallback: 'none' | 'arrow') {
  if (value === undefined) return fallback;
  if (value === 'none') return 'none';
  if (arrowheads.has(value)) return 'arrow';
  fail(t('Une terminaison de connecteur Draw.io n’est pas prise en charge.'));
}

function center(node: NativeBox): Point { return { x: node.x + node.w / 2, y: node.y + node.h / 2 }; }

function readConnector(id: string, element: Element, layer: number, named: string, style: Style, nodes: ReadonlyMap<string, BoardObject>, groupId?: string) {
  if ((named && named !== 'defaultEdge') || style.has('shape') && style.get('shape') !== 'connector') {
    fail(t('Un type de connecteur Draw.io n’est pas pris en charge.'));
  }
  const from = nodes.get(readId(element.getAttribute('source')));
  const to = nodes.get(readId(element.getAttribute('target')));
  if (!from || !to) fail(t('Un connecteur Draw.io doit être attaché à deux formes prises en charge sur sa page.'));
  if (groupId && (from.groupId !== groupId || to.groupId !== groupId)) {
    fail(t('Un connecteur placé dans un groupe Draw.io doit relier deux formes du même groupe extérieur.'));
  }
  const position = geometry(element, false);
  const start = center(from);
  const end = center(to);
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  const edgeStyle = style.get('edgeStyle');
  const lineRoute = style.get('curved') === '1' ? 'curve'
    : edgeStyle === 'orthogonalEdgeStyle' || edgeStyle === 'elbowEdgeStyle' ? 'elbow' : 'straight';
  const approximated = !!position?.children.length || (edgeStyle !== undefined && lineRoute === 'straight' && edgeStyle !== 'none')
    || [...style.keys()].some(key => /^(?:entry|exit)[XY]$/u.test(key));
  const text = readLabel(element.getAttribute('value'), style);
  const object: BoardObject = {
    id, type: 'connector', fromId: from.id, toId: to.id, layer, ...appearance(style),
    x, y, w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y),
    points: [start, end].map(point => ({ x: point.x - x, y: point.y - y })), lineAnchors: 'outline', lineRoute,
    linePattern: style.get('dashed') === '1' ? 'dashed' : 'solid',
    lineStartArrow: arrow(style.get('startArrow'), 'none'), lineEndArrow: arrow(style.get('endArrow'), 'arrow'),
    ...(text !== undefined && { text }), ...(groupId && { groupId }),
  };
  return { object, approximated };
}

function vertexBounds(object: BoardObject) {
  if (!object.rotation) return object;
  const radians = object.rotation * Math.PI / 180;
  const w = Math.abs(Math.cos(radians)) * object.w + Math.abs(Math.sin(radians)) * object.h;
  const h = Math.abs(Math.sin(radians)) * object.w + Math.abs(Math.cos(radians)) * object.h;
  const point = center(object);
  return { x: point.x - w / 2, y: point.y - h / 2, w, h };
}

export function projectDrawioPage(model: Element, title: string, id = () => crypto.randomUUID()): DrawioPage {
  if (model.localName !== 'mxGraphModel') fail(t('Une page Draw.io ne contient pas de modèle de diagramme.'));
  const roots = elementList(model, 'root');
  if (roots.length !== 1) fail(t('La racine d’une page Draw.io est manquante ou en double.'));
  const elements = Array.from(roots[0].children);
  if (elements.length > drawioImportLimits.cells) fail(t('Le dessin Draw.io contient trop de cellules.'));
  const cells = new Map<string, DrawioSourceCell>();
  for (const entry of elements) {
    const key = readId(entry.getAttribute('id'));
    if (cells.has(key)) fail(t('Une page Draw.io contient des cellules en double.'));
    const source = entry.localName === 'mxCell'
      ? { element: entry, label: entry.getAttribute('value') } : readDrawioLinkedShape(entry);
    const { element } = source;
    if (['0', 'false'].includes(element.getAttribute('visible') ?? '')
      || ['1', 'true'].includes(element.getAttribute('collapsed') ?? '')) {
      fail(t('Les couches masquées et groupes repliés Draw.io ne sont pas pris en charge.'));
    }
    cells.set(key, source);
  }
  const rootIds = [...cells].filter(([, { element }]) => !element.hasAttribute('parent')).map(([key]) => key);
  if (rootIds.length !== 1) fail(t('Les couches d’une page Draw.io sont invalides.'));
  const layerIds = new Set<string>();
  for (const [key, { element }] of cells) {
    if (key !== rootIds[0] && element.getAttribute('parent') !== rootIds[0]) continue;
    if (element.children.length || element.getAttribute('vertex') === '1' || element.getAttribute('edge') === '1') {
      fail(t('Les couches d’une page Draw.io sont invalides.'));
    }
    if (key !== rootIds[0]) layerIds.add(key);
  }
  if (!layerIds.size) fail(t('Une page Draw.io ne contient pas de couche.'));
  const entries = [...cells].filter(([key]) => key !== rootIds[0] && !layerIds.has(key));
  if (entries.length > drawioImportLimits.pageObjects) fail(t('Une page Draw.io accepte au plus 199 objets.'));
  const groups = new Set<string>();
  const byParent = new Map<string, DrawioCell[]>();
  for (const [key, source] of entries) {
    const { element, linkUrl } = source;
    const vertex = element.getAttribute('vertex') === '1';
    const edge = element.getAttribute('edge') === '1';
    if (vertex === edge) fail(t('Une cellule Draw.io ne correspond pas à une forme ou à un connecteur pris en charge.'));
    const { named, style } = readStyle(element.getAttribute('style') ?? '');
    if (linkUrl && named === 'group') fail(t('Un groupe Draw.io ne peut pas porter un lien de forme.'));
    const group = named === 'group' ? readGroup(element, vertex, style) : undefined;
    if (group) groups.add(key);
    const parent = element.getAttribute('parent') ?? '';
    let siblings = byParent.get(parent);
    if (!siblings) byParent.set(parent, siblings = []);
    siblings.push({ ...source, key, vertex, named, style, group });
  }
  for (const parent of byParent.keys()) {
    if (!layerIds.has(parent) && !groups.has(parent)) fail(t('Une cellule Draw.io doit avoir une couche ou un groupe pris en charge comme parent.'));
  }

  const nodes = new Map<string, BoardObject>();
  const connectors: { id: string; element: Element; layer: number; named: string; style: Style; groupId?: string }[] = [];
  let visited = 0;
  let layer = 0;
  function visit(parent: string, offset: Point, depth: number, groupId?: string) {
    for (const cell of byParent.get(parent) ?? []) {
      const { key, element, vertex, named, style, group } = cell;
      visited++;
      if (group) {
        if (depth === groupDepthLimit) fail(t('Un dessin Draw.io accepte au plus {groupDepthLimit} niveaux de groupes imbriqués.', { groupDepthLimit }));
        visit(key, translatedPoint(group, offset), depth + 1, groupId ?? id());
        continue;
      }
      layer++;
      if (vertex) {
        const node = readVertex(id(), cell, layer, named, style);
        nodes.set(key, groupId ? { ...node, ...translatedPoint(node, offset), groupId } : node);
      } else connectors.push({ id: id(), element, layer, named, style, groupId });
    }
  }
  for (const layerId of layerIds) visit(layerId, { x: 0, y: 0 }, 0);
  if (visited !== entries.length) fail(t('La hiérarchie des groupes Draw.io contient un cycle.'));

  let approximated = 0;
  const objects = [...nodes.values(), ...connectors.map(({ id: edgeId, element, layer, named, style, groupId }) => {
    const result = readConnector(edgeId, element, layer, named, style, nodes, groupId);
    if (result.approximated) approximated++;
    return result.object;
  })];
  const index = new Map(objects.map(object => [object.id, object]));
  const boxes = objects.map(object => object.type === 'connector' ? connectionLineBounds(object, index) : vertexBounds(object));
  const left = Math.min(0, ...boxes.map(box => box.x));
  const top = Math.min(0, ...boxes.map(box => box.y));
  const right = Math.max(144, ...boxes.map(box => box.x + box.w));
  const bottom = Math.max(64, ...boxes.map(box => box.y + box.h));
  const bounds = { x: left - padding, y: top - padding, w: right - left + 2 * padding, h: bottom - top + 2 * padding };
  return { title, objects, bounds, approximated };
}

function positionPages(pages: DrawioPage[]) {
  const w = Math.max(...pages.map(page => page.bounds.w));
  const h = Math.max(...pages.map(page => page.bounds.h));
  const objects = pages.flatMap(({ title, bounds, objects }, index): BoardObject[] => {
    const x = 120 + index % 3 * (w + pageGap);
    const y = 120 + Math.floor(index / 3) * (h + pageGap);
    const frame = { id: crypto.randomUUID(), type: 'frame' as const, text: title, x, y, w: bounds.w, h: bounds.h, fill: '#ffffff' };
    return [frame, ...objects.map(object => ({ ...object, x: x + (object.x - bounds.x), y: y + (object.y - bounds.y), frameParentId: frame.id }))];
  });
  return { objects, titles: pages.map(page => page.title), omitted: 0,
    approximated: pages.reduce((count, page) => count + page.approximated, 0) };
}

export async function readDrawioPages(index: Element, fileBytes: number, signal: AbortSignal) {
  if (index.localName !== 'mxfile' && index.localName !== 'mxGraphModel') fail(t('Sélectionnez un fichier XML .drawio.'));
  const entries = index.localName === 'mxfile' ? elementList(index, 'diagram') : [index];
  if (!entries.length || entries.length > drawioImportLimits.pages) fail(t('Un dessin Draw.io accepte de 1 à 30 pages.'));
  const pages: DrawioPage[] = [];
  let remaining = drawioImportLimits.expandedBytes - fileBytes;
  let objects = 0;
  let cells = 0;
  for (const [position, entry] of entries.entries()) {
    signal.throwIfAborted();
    let model = entry;
    if (entry.localName === 'diagram') {
      if (entry.children.length) {
        const embedded = elementList(entry, 'mxGraphModel');
        if (embedded.length !== 1) fail(t('Une page Draw.io contient plusieurs modèles.'));
        model = embedded[0];
      } else {
        const decoded = await inflateDrawioPage(entry.textContent ?? '', remaining, signal);
        remaining -= decoded.bytes;
        model = readDrawioXml(decoded.source);
      }
    }
    const title = entry.getAttribute('name')?.trim() || t('Page {number}', { number: position + 1 });
    if (title.length > 120) fail(t('Un nom de page Draw.io dépasse 120 caractères.'));
    cells += model.children[0]?.children.length ?? 0;
    if (cells > drawioImportLimits.cells) fail(t('Le dessin Draw.io contient trop de cellules.'));
    const page = projectDrawioPage(model, title);
    objects += 1 + page.objects.length;
    if (objects > drawioImportLimits.objects) fail(t('Un import Draw.io accepte jusqu’à 512 objets, zones incluses.'));
    pages.push(page);
  }
  return positionPages(pages);
}

export async function readDrawioImport(bytes: Uint8Array, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!bytes.length || bytes.length > drawioImportLimits.fileBytes) fail(t('Sélectionnez un fichier .drawio de 2 Mio maximum.'));
  let source: string;
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return fail(t('Le XML du fichier Draw.io doit être encodé en UTF-8.')); }
  return readDrawioPages(readDrawioXml(source), bytes.length, signal);
}
