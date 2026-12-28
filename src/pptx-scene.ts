import { readOfficeArchive, type OfficePackageReader } from './office-package-xml';
import { t } from './i18n/text.ts';

interface Bounds { x: number; y: number; w: number; h: number }
interface TextStyle { fontSize?: number; textColor?: string }

export type PowerPointShape = 'rectangle' | 'rounded-rectangle' | 'ellipse' | 'diamond' | 'triangle';

export type PowerPointItem = Bounds & (
  ({ type: 'text'; text: string } & TextStyle)
  | { type: 'image'; path: string }
  | ({ type: 'shape'; shape: PowerPointShape; text?: string; fill?: string; stroke?: string } & TextStyle)
);

export interface PowerPointSlide { title: string; items: PowerPointItem[] }

// Coordinates, dimensions and font sizes are expressed in EMU.
export interface PowerPointScene { width: number; height: number; slides: PowerPointSlide[]; omitted: number;
  /** Graphiques natifs, qui ne se reprennent pas. */
  charts: number;
  /** Diapositives et objets masqués dans PowerPoint, laissés de côté. */
  hiddenSlides: number; hiddenItems: number }

const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const strictOffice = 'http://purl.oclc.org/ooxml/officeDocument/relationships';
const editions = [
  { presentation: 'http://schemas.openxmlformats.org/presentationml/2006/main',
    drawing: 'http://schemas.openxmlformats.org/drawingml/2006/main', relation: office },
  { presentation: 'http://purl.oclc.org/ooxml/presentationml/main',
    drawing: 'http://purl.oclc.org/ooxml/drawingml/main', relation: strictOffice },
];
type Edition = typeof editions[number];
const mainType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml';
const slideType = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
const layoutType = 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml';
const imageTypes = new Set(['image/png', 'image/jpeg']);
const activeElements = [
  'oleObj', 'control', 'controls', 'videoFile', 'audioFile', 'wavAudioFile', 'quickTimeFile',
  'hlinkClick', 'hlinkHover', 'hlinkMouseOver', 'webExtension',
];
const simplePlaceholders = new Set(['title', 'ctrTitle', 'subTitle', 'body', 'obj']);
const presets = new Map<string, PowerPointShape>([
  ['rect', 'rectangle'], ['roundRect', 'rounded-rectangle'], ['ellipse', 'ellipse'],
  ['diamond', 'diamond'], ['triangle', 'triangle'],
]);
const slideLimit = 30;
/** Diapositives masquées comprises : borne la lecture, pas l’import. */
const slideReadLimit = 200;
const itemLimit = 512;
const textLimit = 8_192;
const emuLimit = 100_000_000;
const maxSlideMultiple = 16;

function invalid(message = t('La structure de cette présentation PowerPoint est invalide.')): never {
  throw new Error(message);
}

function child(element: Element | null, namespace: string, localName: string): Element | null {
  return Array.from(element?.children ?? []).find(node => node.namespaceURI === namespace && node.localName === localName) ?? null;
}

type Archive = ReturnType<typeof readOfficeArchive>;

function integer(node: Element, name: string, minimum: number, maximum = emuLimit) {
  const value = node.getAttribute(name)?.trim() ?? '';
  const number = /^[+-]?\d{1,12}$/u.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) invalid(t('Une position ou une dimension PowerPoint est invalide.'));
  return number;
}

function transform(shape: Element, { presentation: p, drawing: a }: Edition) {
  const xfrm = child(child(shape, p, 'spPr'), a, 'xfrm');
  if (!xfrm) return undefined;
  if (['flipH', 'flipV'].some(key => ![null, '0', 'false'].includes(xfrm.getAttribute(key)))
    || ![null, '0'].includes(xfrm.getAttribute('rot'))) return null;
  const off = child(xfrm, a, 'off');
  const ext = child(xfrm, a, 'ext');
  if (!off || !ext) invalid(t('Une transformation PowerPoint est incomplète.'));
  return { x: integer(off, 'x', -emuLimit), y: integer(off, 'y', -emuLimit), w: integer(ext, 'cx', 1), h: integer(ext, 'cy', 1) };
}

function placeholder(shape: Element, p: string) {
  const ph = child(child(child(shape, p, 'nvSpPr'), p, 'nvPr'), p, 'ph');
  return ph ? { type: ph.getAttribute('type') ?? 'obj', index: ph.getAttribute('idx') } : undefined;
}

function rgbFill(properties: Element | null, a: string) {
  const rgb = child(child(properties, a, 'solidFill'), a, 'srgbClr')?.getAttribute('val');
  return rgb && /^[a-f\d]{6}$/iu.test(rgb) ? `#${rgb.toLowerCase()}` : undefined;
}

function textRuns(shape: Element, { presentation: p, drawing: a }: Edition) {
  const body = child(shape, p, 'txBody');
  const paragraphs: string[] = [];
  let fontSize: number | undefined;
  let textColor: string | undefined;
  function style(properties: Element | null) {
    const sz = properties?.getAttribute('sz');
    if (fontSize === undefined && sz && /^\d{1,6}$/u.test(sz) && Number(sz) > 0) fontSize = Number(sz) * 127;
    textColor ??= rgbFill(properties, a);
  }
  for (const paragraph of body?.children ?? []) {
    if (paragraph.namespaceURI !== a || paragraph.localName !== 'p') continue;
    const content: string[] = [];
    for (const run of paragraph.children) {
      if (run.namespaceURI !== a) continue;
      if (run.localName === 'br') content.push('\n');
      if (run.localName === 'r' || run.localName === 'fld') {
        style(child(run, a, 'rPr'));
        content.push(child(run, a, 't')?.textContent ?? '');
      }
    }
    style(child(child(paragraph, a, 'pPr'), a, 'defRPr'));
    paragraphs.push(content.join(''));
  }
  const text = paragraphs.join('\n');
  if (text.length > textLimit) invalid(t('Un bloc de texte PowerPoint dépasse la taille disponible.'));
  return { text, ...(fontSize !== undefined && { fontSize }), ...(textColor !== undefined && { textColor }) };
}

function nativeShape(element: Element, { presentation: p, drawing: a }: Edition) {
  const visual = child(child(element, p, 'nvSpPr'), p, 'cNvSpPr');
  if (['1', 'true'].includes(visual?.getAttribute('txBox') ?? '')) return;
  const properties = child(element, p, 'spPr');
  const shape = presets.get(child(properties, a, 'prstGeom')?.getAttribute('prst') ?? '');
  if (!shape) return;
  const fill = rgbFill(properties, a);
  const stroke = rgbFill(child(properties, a, 'ln'), a);
  return { shape, ...(fill && { fill }), ...(stroke && { stroke }) };
}

function embeddedImage(shape: Element, part: string, archive: Archive, { presentation: p, drawing: a, relation: r }: Edition) {
  const fill = child(shape, p, 'blipFill');
  const id = child(fill, a, 'blip')?.getAttributeNS(r, 'embed');
  const image = id ? archive.relationsFor(part).get(id) : undefined;
  if (!image || image.kind !== 'image' || !archive.names.has(archive.partKey(image.target))) {
    return invalid(t('Une image embarquée de la présentation est manquante.'));
  }
  const type = archive.contentType(image.target) ?? '';
  const extension = /\.png$/iu.test(image.target) ? 'image/png' : /\.jpe?g$/iu.test(image.target) ? 'image/jpeg' : '';
  if (!imageTypes.has(type) || extension !== type) invalid(t('Seules les images PowerPoint PNG et JPEG embarquées sont prises en charge.'));
  const crop = child(fill, a, 'srcRect');
  return { path: image.target, cropped: !!crop && Array.from(crop.attributes).some(attribute => Number(attribute.value) !== 0) };
}

/** Objet masqué par le volet Sélection de PowerPoint. */
function isHidden(element: Element, p: string) {
  const heading = Array.from(element.children).find(node => node.namespaceURI === p && /^nv\w+Pr$/u.test(node.localName));
  return ['1', 'true'].includes(child(heading ?? null, p, 'cNvPr')?.getAttribute('hidden') ?? '');
}

/** Un graphique natif : la diapositive n’en porte que l’adresse, ses chiffres sont dans un classeur qui n’est jamais ouvert. */
const isChart = (shape: Element) => ['graphicFrame', 'grpSp', 'AlternateContent'].includes(shape.localName)
  && [...shape.getElementsByTagName('*')].some(node => node.localName === 'graphicData' && /\/drawingml\/(?:2006\/)?chart$|\/drawing\/2014\/chartex$/u.test(node.getAttribute('uri') ?? ''));

/** Rien pour une diapositive masquée. */
function parseSlide(part: string, archive: Archive, edition: Edition, width: number, height: number, index: number) {
  const { presentation: p } = edition;
  if (archive.contentType(part) !== slideType) invalid();
  const slide = archive.read(part);
  if (slide.namespaceURI !== p || slide.localName !== 'sld') invalid();
  if (['0', 'false'].includes(slide.getAttribute('show') ?? '')) return;
  const scene = child(slide, p, 'cSld');
  const tree = child(scene, p, 'spTree');
  if (!tree) invalid();
  const items: PowerPointItem[] = [];
  let title = scene?.getAttribute('name')?.trim() || '';
  let charts = 0;
  let omitted = 0;
  let hidden = 0;
  let fallbackCount = 0;
  let layoutShapes: Map<string, Element> | undefined;
  const layoutPlaces = new Map<Element, ReturnType<typeof transform>>();
  function inherited(ph: NonNullable<ReturnType<typeof placeholder>>) {
    if (!layoutShapes) {
      const layout = Array.from(archive.relationsFor(part).values()).find(({ kind }) => kind === 'slideLayout');
      if (layout && archive.contentType(layout.target) !== layoutType) invalid();
      // Une seule lecture de la mise en page ; la première forme d’un numéro ou d’un type l’emporte.
      layoutShapes = new Map();
      for (const shape of layout ? child(child(archive.read(layout.target), p, 'cSld'), p, 'spTree')?.children ?? [] : []) {
        const candidate = shape.namespaceURI === p && shape.localName === 'sp' && placeholder(shape, p);
        if (!candidate) continue;
        for (const key of [`type:${candidate.type}`, ...(candidate.index === null ? [] : [`index:${candidate.index}`])]) {
          if (!layoutShapes.has(key)) layoutShapes.set(key, shape);
        }
      }
    }
    const match = layoutShapes.get(ph.index !== null ? `index:${ph.index}` : `type:${ph.type}`);
    if (match) {
      if (!layoutPlaces.has(match)) layoutPlaces.set(match, transform(match, edition));
      const geometry = layoutPlaces.get(match);
      if (geometry) return geometry;
    }
    const isTitle = ph.type === 'title' || ph.type === 'ctrTitle';
    if (!isTitle && fallbackCount >= 5) return;
    return { x: Math.round(width * .08), y: Math.round(height * (isTitle ? .08 : .30 + .12 * fallbackCount++)),
      w: Math.round(width * .84), h: Math.round(height * (isTitle ? .18 : .12)) };
  }
  const visible = (bounds: Bounds | null | undefined): bounds is Bounds => Boolean(bounds && bounds.w > 0 && bounds.h > 0
    && bounds.w <= width * maxSlideMultiple && bounds.h <= height * maxSlideMultiple
    && bounds.x < width && bounds.y < height && bounds.x + bounds.w > 0 && bounds.y + bounds.h > 0);
  for (const shape of tree.children) {
    if (shape.namespaceURI === p && ['nvGrpSpPr', 'grpSpPr', 'extLst'].includes(shape.localName)) continue;
    if (isHidden(shape, p)) { hidden++; continue; }
    if (shape.namespaceURI === p && shape.localName === 'sp') {
      const ph = placeholder(shape, p);
      const native = !ph ? nativeShape(shape, edition) : undefined;
      const { text, ...style } = textRuns(shape, edition);
      const hasText = text.trim().length > 0;
      if (!native && !hasText) { omitted++; continue; }
      if (!title && (ph?.type === 'title' || ph?.type === 'ctrTitle')) title = text;
      const explicit = transform(shape, edition);
      const bounds = explicit === undefined && ph && simplePlaceholders.has(ph.type) ? inherited(ph) : explicit;
      if (!visible(bounds)) { omitted++; continue; }
      if (native) items.push({ type: 'shape', ...bounds, ...native, ...(hasText && { text, ...style }) });
      else items.push({ type: 'text', ...bounds, text, ...style });
    } else if (shape.namespaceURI === p && shape.localName === 'pic') {
      const { path, cropped } = embeddedImage(shape, part, archive, edition);
      const bounds = transform(shape, edition);
      if (!cropped && visible(bounds)) items.push({ type: 'image', ...bounds, path });
      else omitted++;
    } else if (isChart(shape)) charts++;
    else omitted++;
  }
  const normalized = Array.from(title.replace(/\s+/gu, ' ').trim()).slice(0, 160).join('');
  return { slide: { title: normalized || t('Diapositive {number}', { number: index + 1 }), items }, omitted, charts, hidden };
}

export function parsePowerPointScene(pkg: OfficePackageReader): PowerPointScene {
  const archive = readOfficeArchive(pkg, {
    label: 'PowerPoint',
    relationNamespaces: [office, strictOffice],
    activeElements,
    hasActiveContent: node => node.localName === 'blip' && editions.some(({ relation }) => node.hasAttributeNS(relation, 'link')),
  });
  const roots = Array.from(archive.relationsFor('').values()).filter(({ kind }) => kind === 'officeDocument');
  const part = roots[0]?.target;
  if (roots.length !== 1 || !part || archive.contentType(part) !== mainType) {
    invalid(t('Choisissez une présentation PowerPoint .pptx sans macros.'));
  }
  const presentation = archive.read(part);
  const edition = editions.find(({ presentation: p }) => presentation.namespaceURI === p);
  if (!edition || presentation.localName !== 'presentation') invalid();
  const { presentation: p, relation: r } = edition;
  const size = child(presentation, p, 'sldSz');
  const list = child(presentation, p, 'sldIdLst');
  if (!size || !list) invalid(t('La taille ou l’ordre des diapositives est manquant.'));
  const width = integer(size, 'cx', 1);
  const height = integer(size, 'cy', 1);
  const slides = Array.from(list.children);
  if (!slides.length || slides.length > slideReadLimit) invalid(t('Importez entre 1 et {slideLimit} diapositives.', { slideLimit }));
  const resolved = new Set<string>();
  const order = archive.relationsFor(part);
  let omitted = 0;
  let charts = 0;
  let objects = 0;
  let hiddenSlides = 0;
  let hiddenItems = 0;
  const imported = slides.flatMap((id, index) => {
    if (id.namespaceURI !== p || id.localName !== 'sldId') invalid();
    const item = order.get(id.getAttributeNS(r, 'id') ?? '');
    if (!item || item.kind !== 'slide' || resolved.has(archive.partKey(item.target))) invalid();
    resolved.add(archive.partKey(item.target));
    const result = parseSlide(item.target, archive, edition, width, height, index);
    if (!result) { hiddenSlides++; return []; }
    if (index - hiddenSlides >= slideLimit) invalid(t('Importez entre 1 et {slideLimit} diapositives.', { slideLimit }));
    hiddenItems += result.hidden;
    charts += result.charts;
    objects += result.slide.items.length + result.omitted + result.charts;
    if (objects > itemLimit) invalid(t('Réduisez la présentation à {itemLimit} éléments au maximum.', { itemLimit }));
    omitted += result.omitted;
    return [result.slide];
  });
  if (!imported.length) invalid(t('Toutes les diapositives de cette présentation sont masquées. Affichez-les dans PowerPoint, puis recommencez.'));
  return { width, height, slides: imported, omitted, charts, hiddenSlides, hiddenItems };
}
