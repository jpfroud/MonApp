import { attachmentExtension, attachmentFormat, attachmentFormatOf, refusedAttachmentName, type AttachmentFormat, type AttachmentKind } from '../../server/attachment-kinds.mjs';
import type { BoardObject } from '../model';
import { locale, t } from '../i18n/text.ts';

/**
 * Tuile d’un fichier du tableau. Dans les données, c’est l’objet `video` : le seul à porter un `attachmentId`, et le seul que la
 * version précédente sait relire. Son texte est le nom du fichier.
 */
export type BoardFile = { id: string; name: string; byteLength: number; mediaType: string; version: number; preview?: boolean;
  /** L’espace ferme ce type de fichier à ses invités, dont cette personne fait partie. */
  blocked?: boolean };
export const blockedFileMessage = t('L’espace de travail ne permet pas aux invités d’ouvrir ce type de fichier. Demandez-le à un membre.');
type Known = {
  files?: ReadonlyMap<string, BoardFile>;
  /** Demandés à la dernière lecture de la liste, et absents : un fichier tout juste arrivé n’y est pas encore. */
  missing: ReadonlySet<string>;
  pictures: Map<string, HTMLImageElement>;
  /** Fichier de chaque tuile vue sur ce tableau, même coupée depuis. */
  tiles: Map<string, string>;
};
const known: Known = { missing: new Set(), pictures: new Map(), tiles: new Map() };

/** La liste des fichiers que cette page peut lire ; rien tant qu’elle n’est pas arrivée. */
export function knowFiles(files: readonly BoardFile[] | undefined, asked: readonly string[] = []) {
  known.files = files && new Map(files.map(file => [file.id, file]));
  known.missing = new Set(files && asked.filter(id => !known.files?.has(id)));
  if (!files) { known.pictures.clear(); known.tiles.clear(); }
  else for (const id of known.pictures.keys()) {
    const file = known.files?.get(id);
    if (!file || file.blocked) known.pictures.delete(id);
  }
}
/** Un fichier que cette page vient d’envoyer : connu sans attendre la prochaine lecture de la liste. */
export function knowSentFile(file: BoardFile) { known.files = new Map(known.files).set(file.id, file); }
export const knownFile = (id: string | null | undefined) => id ? known.files?.get(id) : undefined;
export const knowPicture = (id: string, picture: HTMLImageElement) => { known.pictures.set(id, picture); };
export const hasPicture = (id: string) => known.pictures.has(id);

/** Le nom du type vient du serveur en français : la page le redit dans la langue de la personne. */
const formatNames: Record<string, string> = {
  'image/png': t('Image PNG'), 'image/jpeg': t('Image JPEG'), 'image/webp': t('Image WebP'), 'text/plain': t('Texte'),
  'application/vnd.oasis.opendocument.text': t('Texte OpenDocument'), 'application/vnd.oasis.opendocument.spreadsheet': t('Classeur OpenDocument'),
  'application/vnd.oasis.opendocument.presentation': t('Présentation OpenDocument'), 'application/zip': t('Archive ZIP'),
  'audio/mpeg': t('Son MP3'), 'audio/wav': t('Son WAV'), 'audio/mp4': t('Son M4A'), 'video/mp4': t('Vidéo MP4'), 'video/webm': t('Vidéo WebM'),
};
const named = (format: AttachmentFormat | undefined) => format && { ...format, label: formatNames[format.mediaType] ?? format.label };
/** Le même refus que le serveur, dans la langue de la personne. */
export function attachmentRefusal(name: string): string | undefined {
  if (!refusedAttachmentName(name)) return undefined;
  const extension = attachmentExtension(name);
  const current = { doc: 'docx', xls: 'xlsx', ppt: 'pptx' }[extension];
  if (current) return t('L’ancien format .{extension} peut cacher des macros. Enregistrez le document en .{current}, puis ajoutez-le.', { extension, current });
  if (macroDocument.test(extension)) return t('Les documents avec macros sont refusés. Enregistrez une copie sans macros, puis ajoutez-la.');
  return t('Ce type de fichier est refusé. Choisissez un fichier PDF, Word, Excel, PowerPoint, OpenDocument, texte, CSV, Markdown, ZIP, image, son (MP3, WAV, M4A) ou vidéo (MP4, WebM).');
}
const macroDocument = /^(?:do[ct]m|xl(?:sm|tm|sb|am)|p(?:ptm|otm|psm|pam)|sldm)$/u;
export const formatOfFile = (mediaType: string) => named(attachmentFormatOf(mediaType));

const video: AttachmentFormat = { mediaType: 'video/mp4', kind: 'video', label: t('Vidéo') };
export function fileFormat(object: Pick<BoardObject, 'attachmentId' | 'text'>): AttachmentFormat {
  const file = knownFile(object.attachmentId);
  return file && formatOfFile(file.mediaType) || named(attachmentFormat(object.text ?? '')) || video;
}
/** Une tuile de fichier ; une vidéo garde la sienne. */
export const isFileTile = (object: BoardObject) => object.type === 'video' && fileFormat(object).kind !== 'video';
const isGone = (object: BoardObject) => !object.attachmentId || known.missing.has(object.attachmentId);

export function knowTiles(objects: readonly BoardObject[]) {
  for (const { id, type, attachmentId } of objects) if (type === 'video' && attachmentId) known.tiles.set(id, attachmentId);
}
/**
 * Le presse-papiers ne porte jamais un fichier. Collée sur son propre tableau, une tuile retrouve le sien ;
 * `lost` dit s’il en reste sans fichier. `sources` donne, pour chaque objet collé, celui qui a été copié.
 */
export function reattachTiles(objects: readonly BoardObject[], sourceOf: (id: string) => string | undefined) {
  let lost = false;
  const attached = objects.map(object => {
    if (object.type !== 'video' || object.attachmentId) return object;
    const file = knownFile(known.tiles.get(sourceOf(object.id) ?? ''));
    if (!file) { lost = true; return object; }
    return { ...object, attachmentId: file.id };
  });
  return { objects: attached, lost };
}

const quantity = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
export function byteSize(bytes: number) {
  if (bytes < 1024) return t('{value} o', { value: quantity.format(bytes) });
  if (bytes < 1024 ** 2) return t('{value} Kio', { value: quantity.format(bytes / 1024) });
  return t('{value} Mio', { value: quantity.format(bytes / 1024 ** 2) });
}

export const tileSize = (kind: AttachmentKind) => kind === 'video' ? { w: 288, h: 172 } : kind === 'pdf' ? { w: 240, h: 324 } : { w: 280, h: 96 };

export const fileTileColors = { surface: '#ffffff', border: '#cfd5e1', name: '#1f2937', detail: '#566074', page: '#f1f3f8', gone: '#8a93a5' };
const kindColors: Record<AttachmentKind, string> = {
  pdf: '#c0342b', word: '#2458a6', sheet: '#1d7044', slides: '#b4491f', text: '#4d5a70', archive: '#7a5a12', audio: '#6a3fb5', video: '#1d2d4b', image: '#2a6f86',
};

type Measure = (text: string, size: number) => number;
type Area = { x: number; y: number; w: number; h: number };
export type FileTileLayout = {
  radius: number; surface: string; border: string;
  /** Page de couleur, son coin plié et l’extension écrite dessus. */
  badge: Area & { color: string; fold: number; text: string; fontSize: number };
  /** Place de la première page, au-dessus du nom. */
  page?: Area;
  picture?: HTMLImageElement;
  lines: { text: string; x: number; y: number; size: number; bold: boolean; color: string }[];
};

/** Coupe au milieu : la fin d’un nom de fichier en dit autant que son début. */
function shortened(text: string, width: number, size: number, measure: Measure) {
  if (measure(text, size) <= width) return text;
  const signs = Array.from(text);
  const tail = Math.min(8, Math.floor(signs.length / 3));
  let low = 0;
  let high = signs.length - tail;
  const cut = (kept: number) => `${signs.slice(0, kept).join('').trimEnd()}…${tail ? signs.slice(-tail).join('') : ''}`;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(cut(middle), size) <= width) low = middle;
    else high = middle - 1;
  }
  return cut(low);
}

function nameLines(name: string, width: number, size: number, measure: Measure) {
  if (measure(name, size) <= width) return [name];
  const signs = Array.from(name);
  let low = 1;
  let high = signs.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(signs.slice(0, middle).join(''), size) <= width) low = middle;
    else high = middle - 1;
  }
  const first = signs.slice(0, low).join('');
  const gap = Math.max(first.lastIndexOf(' '), first.lastIndexOf('-') + 1, first.lastIndexOf('_') + 1);
  const end = gap > first.length / 3 ? gap : first.length;
  return [first.slice(0, end).trimEnd(), shortened(name.slice(end).trimStart(), width, size, measure)];
}

export function fileTileLayout(object: BoardObject, measure: Measure): FileTileLayout {
  const { x, y, w, h } = object;
  const format = fileFormat(object);
  const file = knownFile(object.attachmentId);
  const gone = isGone(object);
  // Le vrai nom d’abord : un texte modifié ne doit pas faire passer un fichier pour un autre.
  const name = file?.name || object.text?.trim() || format.label;
  const tall = h > w * 0.75;
  // Tout grandit avec la tuile : agrandie, elle reste la même.
  const unit = tall ? Math.min(w / 240, h / 200) : Math.min(w / 280, h / 96);
  const pad = 14 * unit;
  const size = 14.5 * unit;
  const small = 12 * unit;
  const footer = tall ? 74 * unit : h;
  const page = tall ? { x: x + pad, y: y + pad, w: w - 2 * pad, h: h - footer - pad } : undefined;
  const picture = !gone && page && object.attachmentId ? known.pictures.get(object.attachmentId) : undefined;
  const badgeHeight = page ? Math.min(92 * unit, page.h * 0.6) : 60 * unit;
  const badgeWidth = badgeHeight * 0.78;
  const badge = {
    x: page ? page.x + (page.w - badgeWidth) / 2 : x + pad, y: page ? page.y + (page.h - badgeHeight) / 2 : y + (h - badgeHeight) / 2,
    w: badgeWidth, h: badgeHeight, fold: badgeWidth * 0.3, color: gone ? fileTileColors.gone : kindColors[format.kind],
    text: (attachmentExtension(file?.name ?? name) || format.kind).slice(0, 4).toUpperCase(), fontSize: badgeHeight * 0.21,
  };
  const left = tall ? x + pad : badge.x + badge.w + 12 * unit;
  const width = Math.max(1, x + w - pad - left);
  const names = nameLines(name, width, size, measure);
  const block = names.length * size * 1.25 + small * 1.5;
  const top = (tall ? y + h - footer : y) + (footer - block) / 2;
  const detail = !object.attachmentId ? t('Fichier non disponible ici') : gone ? t('Fichier absent du tableau') : `${format.label}${file ? ` · ${byteSize(file.byteLength)}` : ''}`;
  return {
    radius: Math.min(10 * unit, w / 5, h / 5), surface: object.fill ?? fileTileColors.surface, border: object.stroke ?? fileTileColors.border, badge, page, picture,
    lines: [
      ...names.map((text, index) => ({ text, x: left, y: top + size * (1 + index * 1.25), size, bold: true, color: object.textColor ?? fileTileColors.name })),
      { text: shortened(detail, width, small, measure), x: left, y: top + names.length * size * 1.25 + small * 1.2, size: small, bold: false,
        color: object.textColor ?? fileTileColors.detail },
    ],
  };
}

/** Contour de la page au coin plié, puis le pli. */
export function badgePaths({ x, y, w, h, fold }: FileTileLayout['badge']) {
  return {
    page: [{ x, y }, { x: x + w - fold, y }, { x: x + w, y: y + fold }, { x: x + w, y: y + h }, { x, y: y + h }],
    fold: [{ x: x + w - fold, y }, { x: x + w - fold, y: y + fold }, { x: x + w, y: y + fold }],
  };
}

/** Place d’une image entière, centrée, sans la déformer. */
export function fitted(area: Area, width: number, height: number): Area {
  const scale = Math.min(area.w / width, area.h / height);
  const w = width * scale;
  const h = height * scale;
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}

/** Tuiles côte à côte, la première sous le pointeur. */
export function sideBySide(sizes: readonly { w: number; h: number }[], point: { x: number; y: number }, columns = 5) {
  const gap = 24;
  const origin = { x: point.x - (sizes[0]?.w ?? 0) / 2, y: point.y - (sizes[0]?.h ?? 0) / 2 };
  let { x, y } = origin;
  let row = 0;
  return sizes.map(({ w, h }, index) => {
    if (index && index % columns === 0) { x = origin.x; y += row + gap; row = 0; }
    const place = { x, y, w, h };
    x += w + gap;
    row = Math.max(row, h);
    return place;
  });
}
