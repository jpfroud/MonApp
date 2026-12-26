import { connectionStyle, connectionGeometry } from '../connection-line';
import { defaultStickyColor } from '../sticky-appearance';
import { waitsForRound } from './held-images';
import type { BoardObject, Point } from '../model';
import { parseTableText } from '../table';
import { holdsContent, privateNoteLimits, type PrivateNote, type PrivateObject, type PrivateObjectType } from './private-mode-api';
import { t } from '../i18n/text.ts';

/** Outils dont le résultat naît privé pendant une manche. */
export const privateTools: ReadonlySet<string> = new Set(['sticky', 'text', 'rect', 'ellipse', 'line', 'arrow', 'connector', 'pen', 'highlight', 'image', 'table']);

const shared = ['strokeWidth', 'opacity'] as const;
const words = ['fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'textColor', 'opacity'] as const;
const shapeFields = [...words, 'shape', 'fill', 'stroke', 'strokeWidth', 'linePattern'] as const;
const lineFields = [...shared, 'color', 'stroke', 'lineRoute', 'linePattern', 'lineStartArrow', 'lineEndArrow'] as const;
const fields: Record<PrivateObjectType, readonly (keyof BoardObject)[]> = {
  text: [...words, 'color', 'fill'], rect: shapeFields, ellipse: shapeFields, line: lineFields, arrow: lineFields, pen: [...shared, 'color', 'stroke'],
  image: [...words, ...shared, 'url', 'imageAlt', 'text', 'fill', 'stroke', 'shape', 'rotation', 'turned'], table: [...words, ...shared, 'text', 'points', 'color', 'fill', 'stroke'],
};

/** Vrai pour ce qui peut rester à son auteur. Un nœud de carte mentale ou une dépendance dit sa place parmi des objets communs. */
export const canBePrivate = (object: BoardObject) => object.type === 'sticky' || object.type === 'connector' && !object.cardDependency
  || Object.hasOwn(fields, object.type) && !waitsForRound(object) && object.type !== 'image' && object.mindMapParentId == null;

export const isTraced = (note: PrivateNote) => note.object?.type === 'pen' || isPrivateLine(note);
export const isPrivateLine = (note: PrivateNote) => note.object?.type === 'line' || note.object?.type === 'arrow';
/** Un trait n’a pas de texte : seules ses extrémités et sa couleur changent. */
export const isWritable = (note: PrivateNote) => !isTraced(note) && !holdsContent(note);
/** Un tableau s’écrit cellule par cellule, sur le tableau. */
export const isPrivateTable = (note: PrivateNote) => note.object?.type === 'table';

export function privateKind(note: PrivateNote): string {
  switch (note.object?.type) {
    case undefined: return t('post-it privé');
    case 'text': return t('texte privé');
    case 'pen': return t('dessin privé');
    case 'line': case 'arrow': return t('trait privé');
    case 'image': return t('image privée');
    case 'table': return t('tableau privé');
    default: return t('forme privée');
  }
}
export const privateName = (note: PrivateNote) => note.object?.type === 'rect' || note.object?.type === 'ellipse'
  ? t('Ma {kind}', { kind: privateKind(note) }) : t('Mon {kind}', { kind: privateKind(note) });

/** Ce que l’objet dit : son texte, la description d’une image ou les cases remplies d’un tableau. */
export function privateWords({ text, object }: PrivateNote): string {
  if (object?.type === 'image') return object.imageAlt || object.text || '';
  if (object?.type !== 'table' || !object.text) return text;
  const words = parseTableText(object.text).flat().filter(cell => cell.trim()).join(', ');
  return words.length > 300 ? `${words.slice(0, 299)}…` : words;
}

/** Retire les points que le tracé garde sans eux, jusqu’à tenir dans la limite du serveur. */
export function simplifyStroke(points: readonly Point[], limit = privateNoteLimits.points): Point[] {
  for (let tolerance = 0.25; ; tolerance *= 1.6) {
    const kept = new Set([0, points.length - 1]);
    const spans: [number, number][] = [[0, points.length - 1]];
    for (let span; (span = spans.pop());) {
      const [first, last] = span;
      const a = points[first], b = points[last];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      let far = tolerance, at = -1;
      for (let index = first + 1; index < last; index++) {
        const { x, y } = points[index];
        const gap = length ? Math.abs((b.x - a.x) * (a.y - y) - (a.x - x) * (b.y - a.y)) / length : Math.hypot(x - a.x, y - a.y);
        // Un retour en arrière sur la même droite compte aussi.
        const beyond = length ? Math.max(0, -((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length, ((x - b.x) * (b.x - a.x) + (y - b.y) * (b.y - a.y)) / length) : 0;
        if (Math.max(gap, beyond) > far) { far = Math.max(gap, beyond); at = index; }
      }
      if (at > 0) { kept.add(at); spans.push([first, at], [at, last]); }
    }
    if (kept.size <= limit) return points.filter((_, index) => kept.has(index));
  }
}

/** Boîte exacte d’un tracé, en unités entières, et ses points comptés depuis son coin. */
export function tracedBox(points: readonly Point[]): Pick<PrivateNote, 'x' | 'y' | 'w' | 'h'> & { points: Point[] } {
  const left = Math.floor(Math.min(...points.map(({ x }) => x))), top = Math.floor(Math.min(...points.map(({ y }) => y)));
  const w = Math.ceil(Math.max(...points.map(({ x }) => x))) - left, h = Math.ceil(Math.max(...points.map(({ y }) => y))) - top;
  return { x: left, y: top, w, h, points: points.map(({ x, y }) => ({ x: x - left, y: y - top })) };
}

/** Un objet du tableau devient un post-it privé, avec sa forme, sa taille et sa couleur. */
export function privateNoteFrom({ x, y, w, h, text, fill, color, shape }: BoardObject): PrivateNote {
  const paper = (fill ?? color ?? '').slice(0, 7);
  const side = (value: number) => Math.round(Math.min(privateNoteLimits.maxSide, Math.max(privateNoteLimits.minSide, value)));
  return { id: crypto.randomUUID(), x, y, w: side(w), h: side(h), text: text ?? '', color: /^#[\da-f]{6}$/iu.test(paper) ? paper : defaultStickyColor, round: shape === 'ellipse' };
}

/** Le même, en gardant sa nature : texte, forme ou trait. Une liaison perd ses attaches et garde sa place. */
export function privateFrom(object: BoardObject): PrivateNote {
  const type = object.type === 'connector' ? connectionStyle(object).lineEndArrow === 'arrow' ? 'arrow' : 'line' : object.type;
  if (!Object.hasOwn(fields, type)) return privateNoteFrom(object);
  const kept = Object.fromEntries(fields[type as PrivateObjectType].flatMap(field => object[field] === undefined || field === 'rotation' && !object.turned ? [] : [[field, object[field]]]));
  // Le texte d’un tableau, ou la légende d’une image, fait partie du contenu rangé à part.
  if (type === 'image' || type === 'table') return { ...privateNoteFrom(object), text: '', w: Math.max(1, Math.round(object.w)), h: Math.max(1, Math.round(object.h)),
    object: { ...kept, type } };
  const base = { ...privateNoteFrom(object), text: object.text ?? '' };
  if (type === 'text' || type === 'rect' || type === 'ellipse') return { ...base, w: Math.max(1, Math.round(object.w)), h: Math.max(1, Math.round(object.h)), object: { ...kept, type } };
  const ends = () => { const { start, end } = connectionGeometry({ ...object, fromId: undefined, toId: undefined }, new Map()); return [start, end]; };
  const drawn = type === 'pen' ? (object.points ?? []).map(({ x, y }) => ({ x: object.x + x, y: object.y + y })) : ends();
  if (!drawn.length) drawn.push({ x: object.x, y: object.y });
  // Un simple point garde deux extrémités, à peine écartées : le serveur attend un tracé.
  if (drawn.length === 1) drawn.push({ x: drawn[0].x + 0.1, y: drawn[0].y });
  const { points, ...box } = tracedBox(type === 'pen' ? simplifyStroke(drawn) : drawn);
  return { ...base, ...box, text: '', object: { ...kept, type: type as PrivateObjectType, points } };
}

/** Objet du tableau équivalent, pour le peindre, le mesurer ou le montrer sur la mini-carte. */
export const asObject = ({ object: { content: _content, ...kept } = {} as PrivateObject, ...note }: PrivateNote): BoardObject => ({ id: `private:${note.id}`, x: note.x, y: note.y, w: note.w, h: note.h, text: note.text,
  ...(kept.type ? kept : { type: 'sticky', color: note.color, shape: note.round ? 'ellipse' : 'rounded-rectangle' }) });

/** Nouvelle taille d’un tracé : ses points suivent sa boîte. */
export function scaledObject(note: PrivateNote, w: number, h: number): PrivateObject | undefined {
  const { object } = note;
  return object?.points && isTraced(note) ? { ...object, points: object.points.map(({ x, y }) => ({ x: note.w ? x / note.w * w : 0, y: note.h ? y / note.h * h : 0 })) } : object;
}
