import { creationTool, creationTools } from './participant-tools.mjs';
import { heldObjectInput, isHeldType } from './private-held-content.mjs';
import { defaultPrivateNoteStyle, packPrivateNote, storedTextLimit, unpackPrivateNote } from './private-note-style.mjs';
import { boardObjectInput, invalid, requireRecord } from './validation.mjs';

// Un texte, une forme ou un trait privé garde sa description à la suite de l’enveloppe d’une note, dans la même colonne et
// en caractères de largeur nulle. L’image précédente lit l’enveloppe seule : elle montre un post-it au même endroit, avec le même texte.
const marker = '\u{e0001}';
const end = '\u{e007f}';
const description = /^\u{e0001}([\u{e0020}-\u{e007e}]+)\u{e007f}([\u{e0020}-\u{e007e}]*)\u{e007f}/u;
/** Début de la description, sans le tracé qui la suit. */
const measured = /^\u{e0001}([\u{e0020}-\u{e007e}]+)\u{e007f}/u;
const tagOffset = 0xe0000;
const firstDigit = 0xe0020;
const base = 95;
/** Chaque point se range en fraction de la boîte, sur deux chiffres par axe. */
const fraction = base * base - 1;
const maxPoints = 700;

const wordFields = ['fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'textColor', 'opacity'];
const shapeFields = [...wordFields, 'shape', 'fill', 'stroke', 'strokeWidth', 'linePattern'];
const lineFields = ['color', 'stroke', 'strokeWidth', 'opacity', 'lineRoute', 'linePattern', 'lineStartArrow', 'lineEndArrow'];
/** Rien qui mène à un autre objet, à un fichier ou à un lien : une liste fermée par type. */
const fieldsByType = new Map([
  ['text', [...wordFields, 'color', 'fill']], ['rect', shapeFields], ['ellipse', shapeFields],
  ['line', lineFields], ['arrow', lineFields], ['pen', ['color', 'stroke', 'strokeWidth', 'opacity']],
]);
const traced = type => type === 'line' || type === 'arrow' || type === 'pen';

/** Types qui naissent privés pendant une manche. Une liaison devient un trait libre dans la page de son auteur. */
export const bornPrivate = object => object.type === 'sticky' || object.type === 'connector' && !object.cardDependency || fieldsByType.has(object.type);

const digits = value => String.fromCodePoint(firstDigit + Math.floor(value / base), firstDigit + value % base);
const share = (value, size) => {
  if (value < -0.5 || value > size + 0.5) throw invalid('Le tracé privé sort de sa boîte.');
  return size ? Math.round(Math.min(1, Math.max(0, value / size)) * fraction) : 0;
};
const place = (part, size) => Math.round(part / fraction * size * 100) / 100;

export function privateObjectInput(input) {
  if (isHeldType(requireRecord(input).type)) return heldObjectInput(input);
  const { type, w, h, points, ...fields } = requireRecord(input);
  const allowed = fieldsByType.get(type);
  if (!allowed || Object.keys(fields).some(field => !allowed.includes(field))) throw invalid('Objet privé invalide.');
  if (traced(type) !== Array.isArray(points) || points && (points.length < 2 || points.length > maxPoints)) throw invalid('Tracé privé invalide.');
  const { id: _id, x: _x, y: _y, ...object } = boardObjectInput({ ...fields, ...(points && { points }), id: 'prive', type, x: 0, y: 0, w, h });
  for (const point of object.points ?? []) { share(point.x, object.w); share(point.y, object.h); }
  return object;
}

/** Outils que demande la création de cet objet, ou d’un post-it. */
export const privateObjectTools = (object = { type: 'sticky' }, isIcon) => creationTools(object, creationTool(object, isIcon));

const paper = ({ fill, color }) => /^#[\da-f]{6}/iu.exec(fill ?? color ?? '')?.[0].toLowerCase() ?? defaultPrivateNoteStyle.color;
const noteSide = value => Math.round(Math.min(2000, Math.max(16, value)));

export function packPrivateObject(text, object) {
  const { points, ...fields } = object;
  const written = JSON.stringify(fields).replace(/[^ -~]/gu, sign => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const path = (points ?? []).map(({ x, y }) => digits(share(x, object.w)) + digits(share(y, object.h))).join('');
  const envelope = packPrivateNote('', { w: noteSide(object.w), h: noteSide(object.h), color: paper(object), round: object.type === 'ellipse' });
  const tags = Array.from(written, sign => String.fromCodePoint(tagOffset + sign.charCodeAt(0))).join('');
  const stored = `${envelope}${marker}${tags}${end}${path}${end}${text}`;
  if (stored.length > storedTextLimit) throw invalid('Cet objet privé est trop détaillé.');
  return stored;
}

const readFields = written => JSON.parse(Array.from(written, sign => String.fromCharCode(sign.codePointAt(0) - tagOffset)).join(''));

function described([, written, path]) {
  try {
    const fields = readFields(written);
    const parts = Array.from(path, sign => sign.codePointAt(0) - firstDigit);
    const points = Array.from({ length: Math.floor(parts.length / 4) }, (_, index) => {
      const [a, b, c, d] = parts.slice(index * 4, index * 4 + 4);
      return { x: place(a * base + b, fields.w), y: place(c * base + d, fields.h) };
    });
    // Relue par la même liste fermée qu’à l’entrée : une description abîmée ne bloque ni la manche, ni sa fin.
    return privateObjectInput({ ...fields, ...(points.length && { points }) });
  } catch { return undefined; }
}

/** Texte et style d’une note, ou texte et description d’un objet. */
export function unpackPrivateObject(stored) {
  const note = unpackPrivateNote(stored);
  const match = description.exec(note.text);
  if (!match) return note;
  const object = described(match);
  return { text: note.text.slice(match[0].length), style: note.style, ...(object && { object }) };
}

/** Signes à lire pour connaître la taille d’un objet : l’enveloppe et ses réglages, jamais son tracé. */
export const measuredLength = 1500;

/** Taille d’une note ou d’un objet, sans relire son tracé : chaque page la demande pour tous les contours. */
export function privateSize(stored) {
  const { text, style } = unpackPrivateNote(stored);
  const match = measured.exec(text);
  try {
    const { w, h } = match ? readFields(match[1]) : style;
    if (Number.isFinite(w) && Number.isFinite(h)) return { w, h };
  } catch { /* Une description abîmée garde la taille du post-it qui la remplace. */ }
  return { w: style.w, h: style.h };
}

/** Taille montrée aux autres, ou publiée sans auteur : le pas de la place, pour ne pas redire le zoom de qui a dessiné. */
export const coarseSize = ({ w, h }, step) => {
  // Jamais plus petite : un texte garderait sinon un mot de moins par ligne.
  const size = value => Math.ceil(value / step) * step;
  return { w: size(w), h: size(h) };
};

/** Le même tracé, posé à pas régulier sur des unités entières : l’écart entre deux pixels de son auteur n’y est plus. */
function redrawn(points) {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point.x - points[index].x, point.y - points[index].y));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const count = Math.min(maxPoints / 2 - 1, Math.max(1, Math.ceil(total / 2)));
  const kept = [];
  for (let index = 0, segment = 0, before = 0; index <= count; index++) {
    const at = total * index / count;
    while (segment < lengths.length - 1 && before + lengths[segment] < at) before += lengths[segment++];
    const part = lengths[segment] ? Math.min(1, (at - before) / lengths[segment]) : 0;
    const from = points[segment], to = points[segment + 1];
    const point = { x: Math.round(from.x + (to.x - from.x) * part), y: Math.round(from.y + (to.y - from.y) * part) };
    if (point.x !== kept.at(-1)?.x || point.y !== kept.at(-1)?.y) kept.push(point);
  }
  if (kept.length < 3) return [kept[0], kept.at(-1)];
  // Les marches de l’arrondi s’adoucissent à partir des seuls points arrondis.
  const between = (a, b) => ({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
  return [kept[0], ...kept.slice(1).flatMap((point, index) => [between(kept[index], point), between(point, kept[index])]), kept.at(-1)];
}

/** Objet publié sans auteur : ni sa taille, ni son tracé ne gardent les décimales du zoom et du défilement de qui l’a fait. */
export function coarseObject(object, step) {
  const { w, h } = coarseSize(object, step);
  if (!object.points) return { ...object, w, h };
  const points = object.points.map(({ x, y }) => ({ x: object.w ? x / object.w * w : 0, y: object.h ? y / object.h * h : 0 }));
  // Un trait droit va d’un bord à l’autre de sa boîte.
  const edge = (value, size) => value > size / 2 ? size : 0;
  return { ...object, w, h, points: points.length === 2 ? points.map(({ x, y }) => ({ x: edge(x, w), y: edge(y, h) })) : redrawn(points) };
}

/** Vrai si un dessin a changé de tracé, et non de seule taille : c’est dessiner de nouveau. */
export function drawnAgain(before, after) {
  if (before?.type !== 'pen' || after.type !== 'pen') return false;
  if (before.points.length !== after.points.length) return true;
  // Chaque tracé se mesure sur ses propres points : la taille déclarée de l’objet ne prouve rien.
  return ['x', 'y'].some(axis => {
    const [old, next] = [before.points, after.points].map(points => {
      const values = points.map(point => point[axis]);
      const least = values.reduce((a, b) => Math.min(a, b)), size = values.reduce((a, b) => Math.max(a, b)) - least;
      return { size, at: values.map(value => size ? (value - least) / size : 0) };
    });
    // Écrasé puis agrandi, un tracé deviendrait n’importe quel autre : sous une unité, il reste sous une unité.
    if (old.size < 1 || next.size < 1) return old.size >= 1 || next.size >= 1;
    const tolerance = 0.001 + 0.02 / Math.min(old.size, next.size);
    return old.at.some((value, index) => Math.abs(value - next.at[index]) > tolerance);
  });
}
