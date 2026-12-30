import { withFixedSigns } from './french-signs.ts';
import { boardImageSides } from './board-export/largest-image.ts';
import { lineAlign, readsRightToLeft } from './bidi.ts';
import { normalizeObjectLink } from '../server/object-link.mjs';
import { editablePresentationLimits } from '../server/presentation-limits.mjs';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import type { BoardRichTextListParagraph, BoardRichTextSegmentStyle } from './board-rich-text-layout.ts';
import { t } from './i18n/text.ts';

export interface BoardPresentationSlide { title: string; image: Blob; width: number; height: number }

export interface EditableBoardPresentationParagraph {
  runs: ReadonlyArray<BoardRichTextSegmentStyle & { text: string }>;
  list?: BoardRichTextListParagraph;
}

export interface EditableBoardPresentationShape {
  kind: 'text' | 'rect' | 'rounded' | 'ellipse' | 'diamond' | 'triangle';
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  fill?: string | null;
  stroke?: string | null;
  strokeWidth?: number;
  textColor?: string;
  fontSize?: number;
  /** Taille calculée d’un post-it « Auto » : trop petite pour PowerPoint, elle s’y arrête à la plus petite permise. */
  automaticSize?: boolean;
  textAlign?: 'left' | 'center' | 'right';
  /** Personne n’a choisi l’alignement : une ligne lue de droite à gauche commence à droite. */
  naturalAlign?: true;
  textInset?: number;
  textAnchor?: 'center';
  paragraphs?: () => Iterable<EditableBoardPresentationParagraph>;
  /** Titre d’une colonne de planificateur : il appartient à la colonne et ne compte pas comme un objet de plus. */
  caption?: true;
  /** Objet du tableau, pour que ses connecteurs s’y attachent. */
  objectId?: string;
  /** Lien associé à l’objet : toute sa forme y mène. */
  link?: string;
  /** Contour tireté ou pointillé d’une colonne. */
  dash?: 'dashed' | 'dotted';
  /** Angle en degrés, autour du centre. */
  rotation?: number;
  groupId?: string;
}

type EditableText = Pick<EditableBoardPresentationShape, 'text' | 'textColor' | 'fontSize' | 'automaticSize' | 'textAlign' | 'naturalAlign' | 'paragraphs'>;

/** Une cellule, à son rang ; fusionnée, elle couvre `rows` lignes et `columns` colonnes. */
export interface EditableBoardPresentationCell extends EditableText {
  row: number;
  column: number;
  rows: number;
  columns: number;
  textInset: number;
  fill: string | null;
}

/** Tableau de cellules : un vrai tableau PowerPoint. */
export interface EditableBoardPresentationTable extends Pick<EditableBoardPresentationShape, 'x' | 'y' | 'width' | 'height' | 'fill' | 'stroke' | 'strokeWidth' | 'link' | 'rotation' | 'groupId'> {
  kind: 'table';
  caption?: true;
  /** Largeur de chaque colonne et hauteur de chaque ligne montrées. */
  columnWidths: readonly number[];
  rowHeights: readonly number[];
  cells: readonly EditableBoardPresentationCell[];
}

/** Octets d’une image, dans un format que PowerPoint lit partout, et ses dimensions en pixels. */
export type PptxPicture = { bytes: Uint8Array<ArrayBuffer>; extension: 'png' | 'jpg'; width: number; height: number };

export interface EditableBoardPresentationPicture extends Pick<EditableBoardPresentationShape, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'groupId'> {
  kind: 'picture';
  caption?: true;
  objectId?: string;
  image: PptxPicture;
  /** Texte de remplacement ; vide, l’image est décorative. */
  description?: string;
}

type LineHead = 'arrow' | 'triangle' | 'oval' | 'diamond';
type LineAttachment = { objectId: string; side: 'top' | 'left' | 'bottom' | 'right' };

/** Une ligne ou un connecteur, dans le repère de la diapositive. Il peut en sortir, comme à l’écran. */
export interface EditableBoardPresentationLine {
  kind: 'line';
  /** Liaison d’une carte mentale ou trait d’un croquis : il ne compte pas comme un objet de plus. */
  caption?: true;
  /** Dessin à main levée : jamais un connecteur, même droit. */
  drawn?: true;
  groupId?: string;
  /** Sommets d’une ligne brisée, ou les quatre points d’une courbe. */
  points: readonly { x: number; y: number }[];
  curved: boolean;
  stroke: string;
  strokeWidth: number;
  dash?: 'dashed' | 'wide' | 'dotted';
  head?: LineHead;
  tail?: LineHead;
  from?: LineAttachment;
  to?: LineAttachment;
}

export type EditableBoardPresentationItem = EditableBoardPresentationShape | EditableBoardPresentationTable | EditableBoardPresentationPicture | EditableBoardPresentationLine;

export interface EditableBoardPresentationSlide {
  title: string;
  width: number;
  height: number;
  /** Couleur pleine de la zone, blanche sans elle. */
  background?: string;
  /** Titre à l’intérieur de la zone : il appartient à la zone et ne compte pas comme un objet de plus. */
  heading?: EditableBoardPresentationShape;
  shapes: readonly EditableBoardPresentationItem[];
}

export const boardPresentationPptxLimits = Object.freeze({
  slides: editablePresentationLimits.slides,
  imageBytes: 24 * 1024 ** 2,
  fileBytes: 25 * 1024 ** 2,
  maxImageSide: boardImageSides[0],
});

export const editableBoardPresentationPptxLimits = Object.freeze({
  slides: editablePresentationLimits.slides,
  objects: editablePresentationLimits.objects,
  textUnits: 8192,
  xmlBytes: 4 * 1024 ** 2,
  imageBytes: boardPresentationPptxLimits.imageBytes,
  maxFrameSide: 1e8,
});

const mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNamespace = 'http://schemas.openxmlformats.org/package/2006';
const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const tableNamespace = 'http://schemas.openxmlformats.org/drawingml/2006/table';
const presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const namespaces = `xmlns:a="${drawing}" xmlns:r="${office}" xmlns:p="${presentation}"`;
const contentType = 'application/vnd.openxmlformats-officedocument';
const slideWidth = 12_192_000;
const slideHeight = 6_858_000;

const group = `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
  <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`;
const colorMapOverride = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';
const slideBackground = (color = '#ffffff') => `<p:bg><p:bgPr>${solidFill(color, false)}<a:effectLst/></p:bgPr></p:bg>`;
const frameBackground = slideBackground();

function relationships(entries: Array<readonly [kind: string, target: string, external?: true]>) {
  return `${xml}<Relationships xmlns="${packageNamespace}/relationships">${entries.map(([kind, target, external], i) =>
    `<Relationship Id="rId${i + 1}" Type="${office}/${kind}" Target="${escapeXml(target)}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
}

function contentTypes(slideIds: number[], images: readonly PptxPicture['extension'][]) {
  const overrides = [
    ['presentation.xml', `${mime}.main+xml`],
    ['slideMasters/slideMaster1.xml', `${contentType}.presentationml.slideMaster+xml`],
    ['slideLayouts/slideLayout1.xml', `${contentType}.presentationml.slideLayout+xml`],
    ['theme/theme1.xml', `${contentType}.theme+xml`],
    ...slideIds.map(number => [`slides/slide${number}.xml`, `${contentType}.presentationml.slide+xml`]),
  ];
  return `${xml}<Types xmlns="${packageNamespace}/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${[...new Set(images)].map(extension => `\n  <Default Extension="${extension}" ContentType="image/${extension === 'jpg' ? 'jpeg' : extension}"/>`).join('')}
  ${overrides.map(([part, type]) => `<Override PartName="/ppt/${part}" ContentType="${type}"/>`).join('')}
</Types>`;
}

function theme() {
  const colorScheme = {
    dk1: '17242B', lt1: 'FFFFFF', dk2: '314A56', lt2: 'EEF5F7', accent1: '007C78', accent2: '4B728C',
    accent3: '8A5A3B', accent4: '8562A1', accent5: '749951', accent6: 'A24D67', hlink: '065C9C', folHlink: '754A85',
  };
  const hues = Object.entries(colorScheme).map(([name, color]) => `<a:${name}><a:srgbClr val="${color}"/></a:${name}>`).join('');
  const font = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  // The theme style lists each require at least three entries.
  const lines = [9525, 25400, 38100].map(width => `<a:ln w="${width}">${fill}<a:prstDash val="solid"/></a:ln>`).join('');
  return `${xml}<a:theme xmlns:a="${drawing}" name="Canevif"><a:themeElements>
  <a:clrScheme name="Canevif">${hues}</a:clrScheme>
  <a:fontScheme name="Canevif"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>
  <a:fmtScheme name="Canevif"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst>
  <a:lnStyleLst>${lines}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst>
  <a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme>
</a:themeElements></a:theme>`;
}

function slideMaster() {
  return `${xml}<p:sldMaster ${namespaces}>
  <p:cSld name="Canevif"><p:spTree>${group}</p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3"
    accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
  <p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles>
</p:sldMaster>`;
}

function slideLayout() {
  return `${xml}<p:sldLayout ${namespaces} type="blank" preserve="1">
  <p:cSld name="${escapeXml(t('Vierge'))}"><p:spTree>${group}</p:spTree></p:cSld>${colorMapOverride}
</p:sldLayout>`;
}

function presentationPart(slideIds: number[]) {
  return `${xml}<p:presentation ${namespaces}>
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${slideIds.map(number => `<p:sldId id="${255 + number}" r:id="rId${1 + number}"/>`).join('')}</p:sldIdLst>
  <p:sldSz cx="${slideWidth}" cy="${slideHeight}" type="screen16x9"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`;
}

const entities: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

function escapeXml(value: string) {
  return value.replace(/[&<>"']/gu, char => entities[char]);
}

function slideName(value: string, number: number) {
  const printable = value.replace(/\s+/gu, ' ').replace(/[\u0000-\u001F\u007F-\u009F\uD800-\uDFFF\uFFFE\uFFFF]/gu, '').trim();
  return Array.from(printable).slice(0, 160).join('') || t('Zone {number}', { number });
}

function slideGeometry(width: number, height: number) {
  const scale = Math.min(slideWidth / width, slideHeight / height);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  return { scale, w, h, x: Math.floor((slideWidth - w) / 2), y: Math.floor((slideHeight - h) / 2) };
}

function slidePart(slide: BoardPresentationSlide, number: number) {
  const { w, h, x, y } = slideGeometry(slide.width, slide.height);
  const title = escapeXml(slideName(slide.title, number));
  return `${xml}<p:sld ${namespaces}>
  <p:cSld name="${title}">${frameBackground}<p:spTree>${group}
    <p:pic>
      <p:nvPicPr><p:cNvPr id="2" name="${title}" descr="${title}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
      <p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
    </p:pic>
  </p:spTree></p:cSld>${colorMapOverride}
</p:sld>`;
}

type PresentationParts = Record<string, Uint8Array>;
type EncodeXml = (value: string) => Uint8Array;

function presentationParts(slideIds: number[], encode: EncodeXml, images: readonly PptxPicture['extension'][]): PresentationParts {
  return {
    '[Content_Types].xml': encode(contentTypes(slideIds, images)),
    '_rels/.rels': encode(relationships([['officeDocument', 'ppt/presentation.xml']])),
    'ppt/presentation.xml': encode(presentationPart(slideIds)),
    'ppt/_rels/presentation.xml.rels': encode(relationships([['slideMaster', 'slideMasters/slideMaster1.xml'], ...slideIds.map(number =>
      ['slide', `slides/slide${number}.xml`] as const)])),
    'ppt/slideMasters/slideMaster1.xml': encode(slideMaster()),
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': encode(relationships([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']])),
    'ppt/slideLayouts/slideLayout1.xml': encode(slideLayout()),
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': encode(relationships([['slideMaster', '../slideMasters/slideMaster1.xml']])),
    'ppt/theme/theme1.xml': encode(theme()),
  };
}

function addSlideParts(files: PresentationParts, number: number, markup: string, encode: EncodeXml, jpeg?: Uint8Array,
  links?: ReadonlyMap<string, string>, pictures?: Iterable<string>) {
  const references: Array<readonly [string, string, true?]> = [['slideLayout', '../slideLayouts/slideLayout1.xml']];
  if (jpeg) {
    files[`ppt/media/slide${number}.jpg`] = jpeg;
    references.push(['image', `../media/slide${number}.jpg`]);
  }
  if (links) for (const target of links.keys()) references.push(['hyperlink', target, true]);
  if (pictures) for (const name of pictures) references.push(['image', `../media/${name}`]);
  files[`ppt/slides/slide${number}.xml`] = encode(markup);
  const related = encode(relationships(references));
  files[`ppt/slides/_rels/slide${number}.xml.rels`] = related;
  return related.byteLength;
}

export async function renderBoardPresentationPptx(slides: readonly BoardPresentationSlide[], signal?: AbortSignal): Promise<Blob> {
  const limits = boardPresentationPptxLimits;
  if (!slides.length) throw new Error(t('Aucune zone incluse dans la présentation à exporter.'));
  if (slides.length > limits.slides) throw new Error(t('Réduisez la présentation à {slides} diapositives pour l’export PowerPoint.', { slides: limits.slides }));
  let imageBytes = 0;
  for (const { image, width, height } of slides) {
    if (image.type !== 'image/jpeg' || image.size < 4 || [width, height].some(side => !Number.isSafeInteger(side) || side < 1 || side > limits.maxImageSide)) {
      throw new Error(t('Le rendu d’une diapositive PowerPoint est indisponible.'));
    }
    imageBytes += image.size;
    if (imageBytes > limits.imageBytes) throw new Error(t('Les images de l’export PowerPoint dépassent {mebibytes} Mio.', { mebibytes: limits.imageBytes / 1024 ** 2 }));
  }
  signal?.throwIfAborted();

  const { strToU8, zipSync } = await import('fflate');
  const slideIds = slides.map((_, index) => index + 1);
  const files = presentationParts(slideIds, strToU8, ['jpg']);

  for (const number of slideIds) {
    signal?.throwIfAborted();
    const slide = slides[number - 1];
    const jpeg = new Uint8Array(await slide.image.arrayBuffer());
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg.at(-2) !== 0xff || jpeg.at(-1) !== 0xd9) {
      throw new Error(t('Le rendu d’une diapositive PowerPoint est indisponible.'));
    }
    addSlideParts(files, number, slidePart(slide, number), strToU8, jpeg);
  }
  signal?.throwIfAborted();
  // The JPEG streams are already compressed. Store them directly in the package.
  const output = zipSync(files, { level: 0, mtime: new Date(2020, 0, 1) });
  if (output.byteLength > limits.fileBytes) throw new Error(t('L’export PowerPoint dépasse {mebibytes} Mio.', { mebibytes: limits.fileBytes / 1024 ** 2 }));
  return new Blob([output], { type: mime });
}

/** Rayon des coins d’un rectangle arrondi, à l’échelle du tableau. */
const roundedCorner = 10;
const editablePresets = { text: 'rect', rect: 'rect', rounded: 'roundRect', ellipse: 'ellipse', diamond: 'diamond', triangle: 'triangle' } as const;
const paragraphAlignment = { left: 'l', center: 'ctr', right: 'r' } as const;
const invalidXmlText = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u;
const drawingMlTextMarginLimit = 51_206_400;

function solidFill(color: string | null | undefined, allowAlpha = true) {
  if (allowAlpha && (color == null || color === 'transparent')) return '';
  if (typeof color !== 'string' || !/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(color)
    || !allowAlpha && (color.length === 5 || color.length === 9)) {
    throw new Error(t('Une couleur doit être un code hexadécimal PowerPoint compatible.'));
  }
  const hex = color.slice(1).toUpperCase();
  const rgba = hex.length < 6 ? [...hex].map(digit => digit + digit).join('') : hex;
  const rgb = rgba.slice(0, 6);
  const alpha = rgba.length === 8 ? Number.parseInt(rgba.slice(6), 16) : 255;
  if (alpha === 0) return '';
  const colorPart = alpha === 255 ? `<a:srgbClr val="${rgb}"/>`
    : `<a:srgbClr val="${rgb}"><a:alpha val="${Math.round(alpha * 100_000 / 255)}"/></a:srgbClr>`;
  return `<a:solidFill>${colorPart}</a:solidFill>`;
}

// Use the corresponding installed Office fonts so the runs remain editable.
const editableTypefaces = { sans: 'Arial', serif: 'Georgia', mono: 'Courier New' } as const;

function linkMarkup(link: string, links: Map<string, string>) {
  const target = normalizeObjectLink(link);
  if (!target) throw new Error(t('Un lien de texte est incompatible avec PowerPoint.'));
  let id = links.get(target);
  if (id === undefined) {
    id = `rId${links.size + 2}`; // rId1 is always the slide layout, and pictures come after the links.
    links.set(target, id);
  }
  return `<a:hlinkClick r:id="${id}"/>`;
}

function editableRun(run: EditableBoardPresentationParagraph['runs'][number], fontSize: number, links: Map<string, string>) {
  const marks = `${run.fontWeight >= 700 ? ' b="1"' : ''}${run.fontStyle === 'italic' ? ' i="1"' : ''}`
    + `${run.underline ? ' u="sng"' : ''}${run.strikethrough ? ' strike="sngStrike"' : ''}`;
  const family = run.family && editableTypefaces[run.family];
  const typeface = family ? `<a:latin typeface="${family}"/>` : '';
  const highlight = run.highlight && /^#[\da-f]{6}$/iu.test(run.highlight) ? `<a:highlight><a:srgbClr val="${run.highlight.slice(1).toUpperCase()}"/></a:highlight>` : '';
  const hyperlink = run.link === undefined ? '' : linkMarkup(run.link, links);
  return `<a:r><a:rPr sz="${fontSize}"${marks}>${solidFill(run.color, false)}${highlight}${typeface}${hyperlink}</a:rPr>`
    + `<a:t>${escapeXml(run.text)}</a:t></a:r>`;
}

/** Alignement et sens d’un paragraphe : PowerPoint range lui-même les mots d’un texte lu de droite à gauche. */
function paragraphDirection(line: string, align: keyof typeof paragraphAlignment, chosen: boolean) {
  const rtl = readsRightToLeft(line);
  return `algn="${paragraphAlignment[lineAlign(align, chosen ? align : undefined, rtl)]}"${rtl ? ' rtl="1"' : ''}`;
}

function editableParagraphProperties(list: BoardRichTextListParagraph | undefined, direction: string,
  fontSize: number) {
  let properties = direction;
  let bullet = '<a:buNone/>';
  if (list) {
    const indent = Math.round(fontSize * 127 * 1.1);
    const margin = list.depth * indent;
    if (margin > drawingMlTextMarginLimit) {
      throw new Error(t('L’indentation dépasse la plage PowerPoint. Vous pouvez exporter la présentation en images.'));
    }
    properties += ` lvl="${list.depth - 1}" marL="${margin}" indent="${-indent}"`;
    bullet = list.kind === 'bullet' ? '<a:buChar char="•"/>'
      : `<a:buAutoNum type="arabicPeriod"${list.marker === '1.' ? ' startAt="1"' : ''}/>`;
  }
  return `<a:pPr ${properties}>${bullet}</a:pPr>`;
}

function editableParagraphs(shape: EditableText & { kind: string }, scale: number, links: Map<string, string>) {
  const text = shape.text ?? '';
  if (text.length > editableBoardPresentationPptxLimits.textUnits || invalidXmlText.test(text)) {
    throw new Error(t('Un texte dépasse la longueur permise ou contient un caractère interdit en XML.'));
  }
  if (shape.kind === 'text' && !text.trim()) throw new Error(t('Une zone de texte vide ne peut pas être reprise à l’import.'));
  if (!text) return '';
  const wanted = Math.round((shape.fontSize ?? (shape.kind === 'text' ? 23 : 17)) * scale / 127);
  const fontSize = shape.automaticSize ? Math.max(100, wanted) : wanted;
  if (!Number.isSafeInteger(fontSize) || fontSize < 100 || fontSize > 400_000) {
    throw new Error(t('Une taille de texte sort de la plage PowerPoint.'));
  }
  const align = shape.textAlign ?? 'left';
  if (!Object.hasOwn(paragraphAlignment, align)) throw new Error(t('Un alignement de texte est invalide.'));
  const ink = solidFill(shape.textColor ?? '#29263d', false);
  let paragraphs: string;
  if (shape.paragraphs) {
    const source = text.replace(/\r\n?/gu, '\n');
    const lines = source.split('\n');
    const markup: string[] = [];
    for (const paragraph of shape.paragraphs()) {
      if (paragraph.runs.map(run => run.text).join('') !== lines[markup.length]) {
        throw new Error(t('Le texte mis en forme ne correspond pas au texte de la forme.'));
      }
      // La ligne entière décide : le mot et son signe peuvent appartenir à deux passages.
      const fixed = withFixedSigns(lines[markup.length]);
      let at = 0;
      const runs = paragraph.runs.map(run => editableRun({ ...run, text: fixed.slice(at, at += run.text.length) }, fontSize, links)).join('');
      if (paragraph.list && !paragraph.list.marker) {
        if (!markup.length) throw new Error(t('Une continuation de liste doit suivre un paragraphe.'));
        markup.push('<a:br/>' + runs);
      } else {
        const previous = markup.length ? '</a:p>' : '';
        markup.push(previous + '<a:p>' + editableParagraphProperties(paragraph.list, paragraphDirection(lines[markup.length], align, !shape.naturalAlign), fontSize) + runs);
      }
    }
    if (markup.length !== lines.length) throw new Error(t('Un paragraphe PowerPoint est manquant.'));
    paragraphs = markup.join('') + '</a:p>';
  } else {
    paragraphs = text.split('\n').map(line => `<a:p><a:pPr ${paragraphDirection(line, align, !shape.naturalAlign)}/><a:r>`
      + `<a:rPr sz="${fontSize}">${ink}</a:rPr><a:t>${escapeXml(withFixedSigns(line)).replaceAll('\r', '&#13;')}</a:t></a:r></a:p>`).join('');
  }
  return paragraphs;
}

function textInset(value: number, scale: number) {
  const inset = Math.round(value * scale);
  if (!Number.isSafeInteger(inset) || inset < 0 || inset > 2_147_483_647) throw new Error(t('Une marge de texte sort de la plage PowerPoint.'));
  return inset;
}

function editableTextBody(shape: EditableBoardPresentationShape, scale: number, links: Map<string, string>) {
  const paragraphs = editableParagraphs(shape, scale, links);
  if (!paragraphs) return '';
  const inset = textInset(shape.textInset ?? (shape.kind === 'text' ? 2 : 15), scale);
  const anchor = shape.textAnchor === 'center' ? ' anchor="ctr"' : '';
  return `<p:txBody><a:bodyPr lIns="${inset}" tIns="${inset}" rIns="${inset}" bIns="${inset}"${anchor} vertOverflow="clip" horzOverflow="clip"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody>`;
}

/** Un vrai tableau : ses cases s’écrivent, ses lignes et ses colonnes s’ajoutent dans PowerPoint. */
function editableTableMarkup(table: EditableBoardPresentationTable, line: string, paint: string, scale: number, links: Map<string, string>) {
  // Arrondir chaque bord, et non chaque largeur : la somme reste celle du tableau.
  const sides = (sizes: readonly number[], start: number) => {
    let end = start;
    return sizes.map(size => {
      const from = Math.round(end * scale);
      end += size;
      return Math.max(1, Math.round(end * scale) - from);
    });
  };
  const borders = ['L', 'R', 'T', 'B'].map(side => line.replace('<a:ln', `<a:ln${side}`).replace('</a:ln>', `</a:ln${side}>`)).join('');
  const covered = new Map<string, string>();
  const placed = new Map<string, EditableBoardPresentationCell>();
  for (const cell of table.cells) {
    placed.set(`${cell.row}:${cell.column}`, cell);
    for (let row = 0; row < cell.rows; row++) for (let column = 0; column < cell.columns; column++) {
      // Une case couverte répète l’étendue de son axe, comme PowerPoint l’écrit.
      if (row || column) covered.set(`${cell.row + row}:${cell.column + column}`, `${!row && cell.rows > 1 ? ` rowSpan="${cell.rows}"` : ''}${!column && cell.columns > 1 ? ` gridSpan="${cell.columns}"` : ''}${column ? ' hMerge="1"' : ''}${row ? ' vMerge="1"' : ''}`);
    }
  }
  // Sans taille, PowerPoint prend la sienne et agrandit une ligne basse.
  const empty = (size = 1) => `<a:p><a:endParaRPr sz="${Math.min(400_000, Math.max(100, Math.round(size * scale / 127)))}"/></a:p>`;
  const box = (attributes: string, paragraphs: string, properties: string) =>
    `<a:tc${attributes}><a:txBody><a:bodyPr/><a:lstStyle/>${paragraphs}</a:txBody><a:tcPr${properties}</a:tcPr></a:tc>`;
  const rows = sides(table.rowHeights, table.y).map((height, row) => `<a:tr h="${height}">${table.columnWidths.map((_, column) => {
    const cell = placed.get(`${row}:${column}`);
    if (!cell) return box(covered.get(`${row}:${column}`) ?? '', empty(), `>${borders}${paint}`);
    const inset = textInset(cell.textInset, scale);
    const span = `${cell.rows > 1 ? ` rowSpan="${cell.rows}"` : ''}${cell.columns > 1 ? ` gridSpan="${cell.columns}"` : ''}`;
    return box(span, editableParagraphs({ ...cell, kind: 'table' }, scale, links) || empty(cell.fontSize),
      ` marL="${inset}" marR="${inset}" marT="${inset}" marB="${inset}">${borders}${solidFill(cell.fill) || paint}`);
  }).join('')}</a:tr>`).join('');
  return `<a:tbl><a:tblPr/><a:tblGrid>${sides(table.columnWidths, table.x).map(width => `<a:gridCol w="${width}"/>`).join('')}</a:tblGrid>${rows}</a:tbl>`;
}

type PlacedIds = ReadonlyMap<string, { id: number; kind: EditableBoardPresentationItem['kind'] }>;

/** Rang des points d’attache que PowerPoint numérote sur chaque forme, dans le sens inverse des aiguilles d’une montre depuis le haut. */
const attachmentSites = { four: { top: 0, left: 1, bottom: 2, right: 3 }, eight: { top: 0, left: 2, bottom: 4, right: 6 } } as const;

/** Un trait droit ou coudé devient un connecteur de PowerPoint, attaché à ses formes ; tout autre tracé garde son dessin. */
function editableLinePart(line: EditableBoardPresentationLine, geometry: ReturnType<typeof slideGeometry>, id: number, placed: PlacedIds) {
  const { scale } = geometry;
  if (line.points.length < 2 || !line.points.every(({ x, y }) => [x, y].every(Number.isFinite)) || !Number.isFinite(line.strokeWidth) || line.strokeWidth <= 0) throw new Error(t('Une ligne est incompatible avec PowerPoint.'));
  const points = line.points.map(({ x, y }) => ({ x: geometry.x + Math.round(x * scale), y: geometry.y + Math.round(y * scale) }));
  if (points.some(({ x, y }) => Math.abs(x) > 2_000_000_000 || Math.abs(y) > 2_000_000_000)) throw new Error(t('Une ligne est incompatible avec PowerPoint.'));
  const [start, end] = [points[0], points[points.length - 1]];
  const width = Math.min(20_116_800, Math.max(1, Math.round(line.strokeWidth * scale)));
  const dash = line.dash === 'dashed' ? '<a:prstDash val="dash"/>' : line.dash === 'dotted' ? '<a:prstDash val="dot"/>' : line.dash === 'wide' ? '<a:custDash><a:ds d="400000" sp="800000"/></a:custDash>' : '';
  const tip = (place: 'head' | 'tail') => line[place] ? `<a:${place}End type="${line[place]}"/>` : '';
  const ink = `<a:ln w="${width}"${line.dash === 'dotted' || line.drawn ? ' cap="rnd"' : ''}>${solidFill(line.stroke)}${dash}<a:round/>${tip('head')}${tip('tail')}</a:ln>`;
  const named = `<p:cNvPr id="${id}" name="${escapeXml(t('Connecteur {number}', { number: id - 1 }))}"/>`;
  const attached = (place: 'st' | 'end', target: LineAttachment | undefined) => {
    const node = target && placed.get(target.objectId);
    if (!node || node.kind === 'triangle' || node.kind === 'table') return '';
    return `<a:${place}Cxn id="${node.id}" idx="${attachmentSites[node.kind === 'ellipse' ? 'eight' : 'four'][target.side]}"/>`;
  };
  const connector = (preset: string, frame: string, adjust = '') => `<p:cxnSp><p:nvCxnSpPr>${named}<p:cNvCxnSpPr>${attached('st', line.from)}${attached('end', line.to)}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>`
    + `<p:spPr>${frame}<a:prstGeom prst="${preset}"><a:avLst>${adjust}</a:avLst></a:prstGeom>${ink}</p:spPr></p:cxnSp>`;
  const [dx, dy] = [end.x - start.x, end.y - start.y];
  if (!line.drawn && !line.curved && points.length === 2) {
    return connector('straightConnector1', `<a:xfrm${dx < 0 ? ' flipH="1"' : ''}${dy < 0 ? ' flipV="1"' : ''}><a:off x="${Math.min(start.x, end.x)}" y="${Math.min(start.y, end.y)}"/><a:ext cx="${Math.abs(dx)}" cy="${Math.abs(dy)}"/></a:xfrm>`);
  }
  if (!line.drawn && !line.curved && points.length === 4) {
    const [, first, second] = points;
    const across = Math.abs(first.y - start.y) <= 1 && Math.abs(second.x - first.x) <= 1 && Math.abs(end.y - second.y) <= 1;
    const down = Math.abs(first.x - start.x) <= 1 && Math.abs(second.y - first.y) <= 1 && Math.abs(end.x - second.x) <= 1;
    const [run, reach] = across ? [dx, first.x - start.x] : [dy, first.y - start.y];
    const bend = Math.round(reach / run * 100_000);
    if ((across || down) && Math.abs(run) > 1 && Math.abs(bend) < 1_000_000) {
      const adjust = `<a:gd name="adj1" fmla="val ${bend}"/>`;
      if (across) return connector('bentConnector3', `<a:xfrm${dx < 0 ? ' flipH="1"' : ''}${dy < 0 ? ' flipV="1"' : ''}><a:off x="${Math.min(start.x, end.x)}" y="${Math.min(start.y, end.y)}"/><a:ext cx="${Math.abs(dx)}" cy="${Math.abs(dy)}"/></a:xfrm>`, adjust);
      // Le même coude, tourné d’un quart de tour : son cadre s’écrit avant la rotation, autour du même centre.
      const [w, h] = [Math.abs(dy), Math.abs(dx)];
      return connector('bentConnector3', `<a:xfrm rot="${dy > 0 ? 5_400_000 : 16_200_000}"${dy > 0 === dx > 0 ? ' flipV="1"' : ''}><a:off x="${Math.round((start.x + end.x - w) / 2)}" y="${Math.round((start.y + end.y - h) / 2)}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`, adjust);
    }
  }
  const [left, top] = [Math.min(...points.map(({ x }) => x)), Math.min(...points.map(({ y }) => y))];
  const [w, h] = [Math.max(...points.map(({ x }) => x)) - left, Math.max(...points.map(({ y }) => y)) - top];
  const place = ({ x, y }: { x: number; y: number }) => `<a:pt x="${x - left}" y="${y - top}"/>`;
  const drawn = line.curved ? `<a:cubicBezTo>${points.slice(1).map(place).join('')}</a:cubicBezTo>` : points.slice(1).map(point => `<a:lnTo>${place(point)}</a:lnTo>`).join('');
  return `<p:sp><p:nvSpPr>${named}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${left}" y="${top}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`
    + `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${w}" h="${h}" fill="none"><a:moveTo>${place(start)}</a:moveTo>${drawn}</a:path></a:pathLst></a:custGeom><a:noFill/>${ink}</p:spPr></p:sp>`;
}

function editableShapePart(shape: EditableBoardPresentationItem, slide: EditableBoardPresentationSlide,
  geometry: ReturnType<typeof slideGeometry>, id: number, links: Map<string, string>, placed: PlacedIds, picture: (image: PptxPicture) => string) {
  if (shape.kind === 'line') return editableLinePart(shape, geometry, id, placed);
  const { kind, x, y, width, height } = shape;
  if (kind !== 'table' && kind !== 'picture' && !Object.hasOwn(editablePresets, kind) || ![x, y, width, height].every(Number.isFinite)
    || width <= 0 || height <= 0 || !shape.rotation && (x < 0 || y < 0 || x + width > slide.width || y + height > slide.height)) {
    throw new Error(t('Une forme est incompatible ou dépasse les limites de la zone.'));
  }
  const { scale } = geometry;
  const left = Math.round(x * scale);
  const top = Math.round(y * scale);
  const w = Math.round((x + width) * scale) - left;
  const h = Math.round((y + height) * scale) - top;
  if (w < 1 || h < 1) throw new Error(t('Une forme est trop petite à l’échelle de la diapositive.'));
  const frame = `<a:off x="${geometry.x + left}" y="${geometry.y + top}"/><a:ext cx="${w}" cy="${h}"/>`;
  const turn = shape.rotation ? ` rot="${Math.round((shape.rotation % 360 + 360) % 360 * 60_000) % 21_600_000}"` : '';
  if (shape.kind === 'picture') {
    const described = shape.description ?? '';
    if (invalidXmlText.test(described)) throw new Error(t('Une forme est incompatible ou dépasse les limites de la zone.'));
    return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${escapeXml(t('Image {number}', { number: id - 1 }))}"${described ? ` descr="${escapeXml(described)}"` : ''}/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>`
      + `<p:blipFill><a:blip r:embed="${picture(shape.image)}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm${turn}>${frame}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  }
  const { fill, stroke } = shape;
  const strokeWidth = shape.strokeWidth ?? 1.8;
  if (!Number.isFinite(strokeWidth) || strokeWidth < 0) throw new Error(t('Une épaisseur de trait est invalide.'));
  const strokeColor = solidFill(stroke);
  const lineWidth = Math.round(strokeWidth * scale);
  if (strokeColor && strokeWidth && (lineWidth < 1 || lineWidth > 20_116_800)) {
    throw new Error(t('Un trait sort de la plage PowerPoint.'));
  }
  const line = strokeColor && strokeWidth ? `<a:ln w="${lineWidth}">${strokeColor}${shape.kind !== 'table' && shape.dash ? `<a:prstDash val="${shape.dash === 'dotted' ? 'dot' : 'dash'}"/>` : ''}</a:ln>` : '<a:ln><a:noFill/></a:ln>';
  const paint = solidFill(fill) || '<a:noFill/>';
  const named = `<p:cNvPr id="${id}" name="${escapeXml(t('Objet {number}', { number: id - 1 }))}"${shape.link === undefined ? '/>' : `>${linkMarkup(shape.link, links)}</p:cNvPr>`}`;
  if (shape.kind === 'table') return `<p:graphicFrame><p:nvGraphicFramePr>${named}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>`
    + `<p:xfrm>${frame}</p:xfrm><a:graphic><a:graphicData uri="${tableNamespace}">${editableTableMarkup(shape, line, paint, scale, links)}</a:graphicData></a:graphic></p:graphicFrame>`;
  const textbox = shape.kind === 'text' ? ' txBox="1"' : '';
  return `<p:sp><p:nvSpPr>${named}<p:cNvSpPr${textbox}/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm${turn}>${frame}</a:xfrm>`
    + `<a:prstGeom prst="${editablePresets[shape.kind]}">${kind === 'rounded' ? `<a:avLst><a:gd name="adj" fmla="val ${Math.min(50_000, Math.round(roundedCorner / Math.min(width, height) * 100_000))}"/></a:avLst>` : '<a:avLst/>'}</a:prstGeom>${paint}${line}</p:spPr>${editableTextBody(shape, scale, links)}</p:sp>`;
}

/** Place d’un élément, une fois tourné. */
function itemBounds(item: EditableBoardPresentationItem) {
  if (item.kind === 'line') {
    const [xs, ys] = [item.points.map(({ x }) => x), item.points.map(({ y }) => y)];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const { x, y, w, h } = rotatedShapeBounds({ type: 'rect', x: item.x, y: item.y, w: item.width, h: item.height, rotation: item.rotation, turned: true });
  return [x, y, x + w, y + h];
}

/**
 * Suites d’éléments à réunir en un groupe PowerPoint. Un groupe y est d’un seul tenant : traversé par un autre objet du tableau, il reste
 * en morceaux plutôt que de changer ce qui passe devant. PowerPoint ne groupe pas un tableau de cellules.
 */
function groupedRuns(items: readonly EditableBoardPresentationItem[]) {
  const runs = new Map<string, { start: number; end: number; whole: boolean }>();
  items.forEach(({ groupId, kind }, index) => {
    if (groupId === undefined) return;
    const run = runs.get(groupId);
    if (!run) runs.set(groupId, { start: index, end: index, whole: kind !== 'table' });
    else {
      run.whole &&= run.end === index - 1 && kind !== 'table';
      run.end = index;
    }
  });
  return [...runs.values()].filter(({ start, end, whole }) => whole && end > start);
}

function groupMarkup(items: readonly EditableBoardPresentationItem[], geometry: ReturnType<typeof slideGeometry>, id: number, name: string) {
  const bounds = items.map(itemBounds);
  const side = (rank: number, pick: (...values: number[]) => number) => bounds.reduce((value, box) => pick(value, box[rank]), bounds[0][rank]);
  const place = (value: number, origin: number) => origin + Math.round(value * geometry.scale);
  const [left, top] = [place(side(0, Math.min), geometry.x), place(side(1, Math.min), geometry.y)];
  const [w, h] = [Math.max(1, place(side(2, Math.max), geometry.x) - left), Math.max(1, place(side(3, Math.max), geometry.y) - top)];
  return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${escapeXml(name)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`
    + `<p:grpSpPr><a:xfrm><a:off x="${left}" y="${top}"/><a:ext cx="${w}" cy="${h}"/><a:chOff x="${left}" y="${top}"/><a:chExt cx="${w}" cy="${h}"/></a:xfrm></p:grpSpPr>`;
}

export async function renderEditableBoardPresentationPptx(
  slides: readonly EditableBoardPresentationSlide[], signal?: AbortSignal,
): Promise<Blob> {
  const limits = editableBoardPresentationPptxLimits;
  signal?.throwIfAborted();
  if (!slides.length) throw new Error(t('Aucune zone incluse dans la présentation à exporter.'));
  if (slides.length > limits.slides) throw new Error(t('Réduisez la présentation à {slides} diapositives pour l’export PowerPoint.', { slides: limits.slides }));
  let objectCount = slides.length;
  for (const slide of slides) {
    objectCount += slide.shapes.filter(shape => !shape.caption).length;
    if (objectCount > limits.objects) throw new Error(t('Réduisez la présentation à {objects} objets, zones incluses.', { objects: limits.objects }));
  }

  const { strToU8, zipSync } = await import('fflate');
  const slideIds = slides.map((_, index) => index + 1);
  const files = presentationParts(slideIds, strToU8, slides.flatMap(slide => slide.shapes.flatMap(shape => shape.kind === 'picture' ? [shape.image.extension] : [])));
  const pictureNames = new Map<PptxPicture, string>();
  let imageBytes = 0;
  /** Une image posée plusieurs fois n’est enregistrée qu’une fois. */
  function pictureName(image: PptxPicture) {
    let name = pictureNames.get(image);
    if (name) return name;
    imageBytes += image.bytes.byteLength;
    if (imageBytes > limits.imageBytes) throw new Error(t('Les images de l’export PowerPoint dépassent {mebibytes} Mio.', { mebibytes: limits.imageBytes / 1024 ** 2 }));
    name = `image${pictureNames.size + 1}.${image.extension}`;
    pictureNames.set(image, name);
    files[`ppt/media/${name}`] = image.bytes;
    return name;
  }
  const encoder = new TextEncoder();
  let xmlBytes = 0;
  function addXmlBytes(size: number) {
    xmlBytes += size;
    if (xmlBytes > limits.xmlBytes) throw new Error(t('Les diapositives dépassent la taille de l’export PowerPoint modifiable.'));
  }
  function countXml(markup: string) {
    addXmlBytes(encoder.encode(markup).byteLength);
    return markup;
  }

  for (const number of slideIds) {
    signal?.throwIfAborted();
    const slide = slides[number - 1];
    if (slide.title.length > limits.textUnits || invalidXmlText.test(slide.title)) {
      throw new Error(t('Le titre de la zone {number} est trop long ou contient un caractère interdit en XML.', { number }));
    }
    const name = slideName(slide.title, number);
    try {
      if (![slide.width, slide.height].every(side => Number.isFinite(side) && side > 0 && side <= limits.maxFrameSide)) {
        throw new Error(t('Les dimensions de la zone sont invalides.'));
      }
      const geometry = slideGeometry(slide.width, slide.height);
      if (!Number.isFinite(geometry.scale) || geometry.w < 1 || geometry.h < 1) throw new Error(t('La zone est trop étroite à l’échelle de la diapositive.'));
      const open = countXml(`${xml}<p:sld ${namespaces}><p:cSld name="${escapeXml(name)}">${slideBackground(slide.background)}<p:spTree>${group}`);
      const links = new Map<string, string>();
      const items = slide.heading ? [slide.heading, ...slide.shapes] : slide.shapes;
      const placed: PlacedIds = new Map(items.flatMap((item, index) => 'objectId' in item && item.objectId ? [[item.objectId, { id: index + 2, kind: item.kind }]] : []));
      // Le nombre de liens se connaît à la fin : les images s’écrivent d’abord avec un repère, remplacé ensuite.
      const pictures: string[] = [];
      const picture = (image: PptxPicture) => {
        const name = pictureName(image);
        if (!pictures.includes(name)) pictures.push(name);
        return `image${pictures.indexOf(name)}`;
      };
      const shapes = items.map((shape, index) => countXml(editableShapePart(shape, slide, geometry, index + 2, links, placed, picture)))
        .map(markup => markup.replace(/ r:embed="image(\d+)"/gu, (_, rank) => ` r:embed="rId${links.size + 2 + Number(rank)}"`));
      for (const [index, { start, end }] of groupedRuns(items).entries()) {
        shapes[start] = countXml(groupMarkup(items.slice(start, end + 1), geometry, items.length + 2 + index, t('Groupe {number}', { number: index + 1 }))) + shapes[start];
        shapes[end] += countXml('</p:grpSp>');
      }
      const close = countXml(`</p:spTree></p:cSld>${colorMapOverride}</p:sld>`);
      const relationshipBytes = addSlideParts(files, number, open + shapes.join('') + close, strToU8, undefined, links, pictures);
      if (links.size || pictures.length) addXmlBytes(relationshipBytes);
    } catch (error) {
      throw new Error(t('Zone « {name} ». {reason}', { name, reason: error instanceof Error ? error.message : t('Le rendu PowerPoint est indisponible.') }));
    }
  }
  signal?.throwIfAborted();
  const output = zipSync(files, { level: 0, mtime: new Date(2020, 0, 1) });
  return new Blob([output], { type: mime });
}
