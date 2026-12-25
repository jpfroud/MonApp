import { createHash } from 'node:crypto';
import { packPreview } from './board-preview-format.mjs';
import { carriedTagColors } from './board-tag-rules.mjs';
import { handRouteReach, lineLookFields } from './drawing-looks.mjs';
import { frameAppearance, frameTitleText, shownFrame } from './frame-appearance.mjs';
import { mindMapBranchStyles } from './mind-map-branch-style.mjs';
import { concealCovered } from './outline-covered-view.mjs';
import { rotatedShapeBounds, shapeRotationDegrees } from './shape-rotation.mjs';
import { parseTableText, serializeTableText, tableColumnLimit, tableRowLimit } from './table-text.mjs';
import { RequestError } from './validation.mjs';

/** Place du dessin dans la tuile de `src/home/board-previews.ts` ; `margin` est la marge du rendu SVG, en unités du tableau. */
const tile = { width: 452, height: 272, scale: 1.1, margin: 32 };
/** Tailles dans la tuile, en pixels : en dessous, le détail ne se voit pas et n’est pas envoyé. */
const visible = { object: 0.35, point: 0.6, stroke: 0.6, letters: 1.2, crowdedLetters: 2, line: 0.45, written: 3.5, image: 5, detail: 14 };
/** Au plus une teinte et une fusion par case. */
// Par cellule : un fond, une encre et un texte ; plus les fusions et les tailles.
const tableStyles = 4 * tableRowLimit * tableColumnLimit;
/** Temps de préparation accordé à un compte, en millisecondes : relire des aperçus ne doit pas ralentir les autres. */
export const previewShare = { time: 10_000, window: 60_000 };
const limits = { objects: 12_000, points: 40_000, labels: 500, letters: 60_000, lines: 4_000, images: 3_000_000, kept: 24 * 1024 ** 2 };

const lineTypes = new Set(['line', 'arrow', 'connector']);
const inlineImage = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/iu;
const hiddenInk = '#00000000';
/** Aplat d’un objet trop petit pour ses détails, avec les teintes que le tableau lui donne par défaut. */
const blocks = {
  sticky: { fill: '#fff1a5' }, image: { fill: '#dfe5ec' }, code: { fill: '#172335' }, video: { fill: '#1d2d4b' },
  document: { fill: '#ffffff', stroke: '#beccdc' }, chart: { fill: '#ffffff', stroke: '#bacadc' },
  card: { fill: '#ffffff', stroke: '#d7d9e9' }, table: { fill: '#ffffff', stroke: '#d7d9e9' },
};
/** Sans leur texte, ces objets n’ont plus rien à montrer d’autre que leur aplat. */
const textOnly = new Set(['code', 'video', 'document', 'chart']);
const paragraphs = new Set(['sticky', 'text', 'rect', 'ellipse', 'card']);

// Seuls ces champs partent. Un champ nouveau qui change le dessin s’ajoute ici ; jamais une personne, un lien ou un auteur.
const boxFields = ['color', 'fill', 'stroke', 'strokeWidth', 'shape', 'figure', 'opacity'];
const labelFields = ['textColor', 'fontSize', 'fontWeight', 'fontStyle', 'textAlign'];
const lineFields = ['lineRoute', 'lineAnchors', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'labelPosition', 'cardDependency', ...lineLookFields];

function pick(object, fields) {
  return Object.fromEntries(fields.filter(field => object[field] != null).map(field => [field, object[field]]));
}

function drawnArea(object, index) {
  if (object.type === 'pen') {
    // Un simple appui du crayon n’a ni largeur ni hauteur : seule l’épaisseur du trait se voit.
    const { x, y, w, h } = rotatedShapeBounds(object), width = object.strokeWidth ?? 2.5;
    return { x: x - width / 2, y: y - width / 2, w: w + width, h: h + width };
  }
  if (!lineTypes.has(object.type)) return rotatedShapeBounds(object);
  const { x, y, w, h, points: [start, end] = [] } = object;
  const from = index.get(object.fromId), to = index.get(object.toId);
  // Un lien d’un objet vers lui-même en sort par la droite, comme dans `src/connection-line.ts`.
  if (from && from === to) return { x: from.x, y: from.y, w: from.w + 44, h: from.h };
  const a = from ? { x: from.x + from.w / 2, y: from.y + from.h / 2 } : { x: x + (start?.x ?? 0), y: y + (start?.y ?? 0) };
  const b = to ? { x: to.x + to.w / 2, y: to.y + to.h / 2 } : { x: x + (end?.x ?? w), y: y + (end?.y ?? h) };
  const reach = handRouteReach(object, a, b, from, to);
  const [across, down] = [[a.x, b.x, ...reach.x], [a.y, b.y, ...reach.y]];
  const left = Math.min(...across), top = Math.min(...down);
  return { x: left, y: top, w: Math.max(...across) - left, h: Math.max(...down) - top };
}

/** Échelle de la tuile, taille de chaque objet à cette échelle, et objets qui touchent le bord du contenu. */
function measure(objects, index) {
  const areas = new Map(objects.map(object => [object, drawnArea(object, index)]));
  const edges = [Infinity, Infinity, -Infinity, -Infinity];
  const outer = [];
  for (const [object, { x, y, w, h }] of areas) {
    if (x < edges[0]) [edges[0], outer[0]] = [x, object];
    if (y < edges[1]) [edges[1], outer[1]] = [y, object];
    if (x + w > edges[2]) [edges[2], outer[2]] = [x + w, object];
    if (y + h > edges[3]) [edges[3], outer[3]] = [y + h, object];
  }
  const scale = Math.min(tile.scale, tile.width / (edges[2] - edges[0] + 2 * tile.margin), tile.height / (edges[3] - edges[1] + 2 * tile.margin));
  return { scale, outer, size: object => Math.max(areas.get(object).w, areas.get(object).h) * scale };
}

/** Des plus grands aux plus petits. À taille égale, l’ordre ne suit pas la création : une limite ne retire pas que les derniers. */
function largestFirst(items, sizeOf) {
  return items.map((item, rank) => ({ item, size: sizeOf(item), turn: Math.imul(rank, 0x9e3779b1) >>> 0 }))
    .sort((a, b) => b.size - a.size || a.turn - b.turn).map(({ item }) => item);
}

function visibleObjects(objects, index, { outer, size }) {
  // Ce qui borde le contenu, porte une ligne ou contient une zone reste, si petit soit-il : le reste se place d’après lui.
  const anchors = new Set(outer);
  for (const { type, fromId, toId, mindMapParentId, frameParentId } of objects) {
    for (const id of [fromId, toId, mindMapParentId, type === 'frame' && frameParentId]) if (index.has(id)) anchors.add(index.get(id));
  }
  let kept = objects.filter(object => anchors.has(object) || size(object) >= visible.object);
  if (kept.length <= limits.objects) return kept;
  const largest = new Set(largestFirst(kept, size).slice(0, limits.objects));
  kept = kept.filter(object => largest.has(object));
  return kept.filter(({ fromId, toId }) => [fromId, toId].every(id => !index.has(id) || largest.has(index.get(id))));
}

/** Texte montré par l’objet ; un reflet de carte montre celui de la carte d’origine. */
function drawnText(object, index) {
  if (object.type === 'frame') return frameTitleText(object.text);
  if (object.type !== 'card' || object.cardMirrorOf === undefined) return object.text;
  const source = index.get(object.cardMirrorOf);
  return source?.type === 'card' && source.cardMirrorOf === undefined ? source.text : undefined;
}

/** Hauteur approchée des lettres, en unités du tableau, et nombre de lignes que le dessin écrira. */
function lettering({ type, w, h, fontSize, tags, textColor, frameTitleHidden }, text) {
  if (type === 'chart') return { height: Math.max(11, Math.min(w, h) / 12), lines: 24 };
  if (!text?.trim()) return type === 'sticky' && tags?.length ? { height: 11, lines: 1 } : null;
  switch (type) {
    case 'document': return { height: 13, lines: 12 };
    case 'code': return { height: 13, lines: Math.min(text.split('\n').length, Math.ceil(h / 18)) + 1 };
    case 'table': return { height: fontSize ?? 17, lines: parseTableText(text).flat().filter(cell => cell.trim()).length };
    case 'video': return { height: Math.min(16, h / 7, w / 8), lines: 1 };
    case 'image': return textColor === hiddenInk ? null : { height: fontSize ?? 14, lines: 1 };
    case 'frame': return frameTitleHidden ? null : { height: fontSize ?? 14, lines: 1 };
    // Un post-it sans taille choisie remplit sa surface : plus le texte est long, plus il est petit.
    case 'sticky': return { height: fontSize ?? Math.min(96, w * 0.56, h * 0.58, Math.sqrt(w * h / (0.68 * text.length))), lines: 1 };
    default: return { height: fontSize ?? (type === 'text' ? 23 : 17), lines: 1 };
  }
}

/**
 * Textes de la tuile. Les plus grands partent, dans la limite de ce qui se dessine vite ; quand ils sont trop nombreux, les
 * plus petits restent tous. D’un texte illisible ne partent que la taille des lettres et le nombre de lignes : la tuile
 * montre quelques traits à sa place.
 */
function visibleTexts(objects, index, { scale, size }) {
  const candidates = [];
  for (const object of objects) {
    const text = drawnText(object, index) ?? '';
    const lettered = lettering(object, text);
    if (lettered) candidates.push({ object, text, ...lettered });
  }
  const small = candidates.filter(({ height }) => height * scale >= visible.letters).reduce((sum, { lines }) => sum + lines, 0);
  const least = small > limits.labels ? visible.crowdedLetters : visible.letters;
  const texts = new Map();
  let { labels, letters, lines: scribbles } = limits;
  for (const { object, text, height, lines } of largestFirst(candidates, item => item.height)) {
    const { type, w, h } = object;
    if (height * scale >= least && lines <= labels && text.length <= letters) {
      labels -= lines;
      letters -= text.length;
      texts.set(object, { text, ...pick(object, labelFields) });
    } else if (paragraphs.has(type) && !shapeRotationDegrees(object) && size(object) >= visible.written && height * scale >= visible.line && scribbles > 0) {
      const rows = Math.min(text.length * 0.55 * height / (Math.max(1, w) * 0.85), Math.max(1, Math.floor(h / (height * 1.3))), size(object) < 5 ? 1 : size(object) < 8 ? 2 : 4);
      scribbles -= Math.ceil(rows);
      texts.set(object, { fontSize: Math.round(height), lines: Number(rows.toFixed(1)), ...pick(object, ['textColor', 'textAlign']) });
    }
  }
  return texts;
}

/** Images intégrées au tableau, les plus grandes dans la tuile d’abord, dans la limite d’une lecture. */
function visibleImages(objects, { size }) {
  const images = new Set();
  let budget = limits.images;
  const candidates = objects.filter(object => object.type === 'image' && size(object) >= visible.image && inlineImage.test(object.url ?? ''));
  for (const object of largestFirst(candidates, size)) {
    if (object.url.length > budget) continue;
    budget -= object.url.length;
    images.add(object);
  }
  return images;
}

function thinned(points, step) {
  let last = points[0];
  return points.filter((point, index) => {
    if (index && index < points.length - 1 && Math.hypot(point.x - last.x, point.y - last.y) < step) return false;
    last = point;
    return true;
  });
}

/** Tracés sans les points qui se confondent dans la tuile. S’il en reste trop, chacun n’en garde qu’un sur quelques-uns. */
function visiblePaths(objects, { scale }) {
  const paths = new Map();
  let total = 0;
  for (const object of objects) {
    if (object.type !== 'pen' || !object.points?.length) continue;
    const points = thinned(object.points, visible.point / scale);
    total += points.length;
    paths.set(object, points);
  }
  const stride = Math.ceil(total / (limits.points - 2 * paths.size));
  if (total > limits.points) for (const [object, points] of paths) {
    paths.set(object, points.filter((_, rank) => rank % stride === 0 || rank === points.length - 1));
  }
  return paths;
}

/** Croquis des notes et cases des tables, les plus grands d’abord, dans la limite d’une lecture. */
function visibleDetails(objects, { size }) {
  const details = new Set();
  let budget = limits.points;
  const candidates = objects.filter(object => (object.type === 'table' || object.stickySketch) && size(object) >= visible.detail);
  for (const object of largestFirst(candidates, size)) {
    const count = object.type === 'table' ? parseTableText(object.text).flat().length + Math.min(tableStyles, object.points?.length ?? 0)
      : object.stickySketch.reduce((sum, stroke) => sum + stroke.length, 0);
    if (count > budget) continue;
    budget -= count;
    details.add(object);
  }
  return details;
}

/**
 * Objets à dessiner dans la miniature d’un tableau. Ce qui y est lisible garde son dessin ; le reste perd son texte,
 * devient un aplat, puis disparaît. Les images trop lourdes ensemble cèdent aussi la place à un aplat. `lines` compte les
 * lignes d’un texte illisible.
 */
export function boardPreviewObjects(content) {
  if (!content.length) return [];
  const objects = content.map(shownFrame);
  const index = new Map(objects.map(object => [object.id, object]));
  const measures = measure(objects, index);
  const { scale, size } = measures;
  const kept = visibleObjects(objects, index, measures);
  const texts = visibleTexts(kept, index, measures);
  const images = visibleImages(kept, measures);
  const paths = visiblePaths(kept, measures);
  const details = visibleDetails(kept, measures);
  // Un identifiant court, dans l’ordre des vrais : la place de deux connecteurs parallèles en dépend.
  const names = new Map(kept.map(({ id }) => id).sort().map((id, rank) => [id, rank.toString(36).padStart(4, '0')]));
  const precision = scale < 0.2 ? 1 : 10;
  const round = value => Math.round(value * precision) / precision;
  /** Un trait fin s’épaissit un peu pour rester visible, sans noircir un tableau chargé ; un trait supprimé le reste. */
  const outline = (width, most = width * 2) => Math.max(width, Math.min(most, visible.stroke / scale));

  const branches = mindMapBranchStyles(objects);

  return kept.map(object => {
    const { type } = object;
    const label = texts.get(object);
    const text = label?.text;
    const angle = shapeRotationDegrees(object);
    const base = { id: names.get(object.id), type, x: round(object.x), y: round(object.y), w: round(object.w), h: round(object.h),
      ...(object.layer && { layer: object.layer }), ...(angle && { rotation: angle, rotationActive: true }) };

    const flattened = type === 'image' ? !images.has(object)
      : blocks[type] && text === undefined && (textOnly.has(type) || size(object) < visible.detail || type === 'table' && !details.has(object));
    if (flattened) {
      const { fill, stroke } = blocks[type];
      return { ...base, type: 'rect', shape: type === 'sticky' && object.shape === 'ellipse' ? 'ellipse' : 'rectangle', ...pick(object, ['opacity']),
        fill: object.fill ?? (type === 'sticky' ? object.color : undefined) ?? fill,
        strokeWidth: 0, ...(stroke && { stroke: object.stroke ?? stroke, strokeWidth: outline(object.strokeWidth ?? 1) }), ...label };
    }

    const drawn = { ...base, ...pick(object, boxFields), ...label };
    switch (type) {
      case 'line': case 'arrow': case 'connector':
        return { ...drawn, ...pick(object, lineFields), strokeWidth: outline(object.strokeWidth ?? 2.5), points: object.points?.slice(0, object.handRoute ? 6 : 2),
          fromId: names.get(object.fromId), toId: names.get(object.toId) };
      case 'pen':
        return { ...drawn, strokeWidth: outline(object.strokeWidth ?? 2.5),
          points: paths.get(object)?.map(({ x, y }) => ({ x: round(x), y: round(y) })) };
      case 'frame': {
        const { stroke, strokeWidth } = frameAppearance(object);
        return { ...drawn, ...pick(object, ['linePattern', 'frameTitleHidden']), stroke, strokeWidth: strokeWidth && outline(strokeWidth, Infinity),
          frameParentId: names.get(object.frameParentId) };
      }
      case 'rect': case 'ellipse': {
        const node = object.mindMapParentId !== undefined && { mindMapParentId: names.get(object.mindMapParentId) ?? null };
        const branch = node.mindMapParentId && branches.get(object.id);
        return { ...drawn, strokeWidth: outline(object.strokeWidth ?? 1.8), ...node,
          ...(branch && { mindMapBranchStyle: { ...branch, strokeWidth: outline(branch.strokeWidth) } }) };
      }
      case 'sticky': return { ...drawn, ...pick(object, [text !== undefined && 'tags', details.has(object) && 'stickySketch']) };
      case 'image': return { ...drawn, url: object.url };
      case 'table': return { ...drawn, strokeWidth: outline(object.strokeWidth ?? 1.8),
        points: details.has(object) ? object.points?.slice(0, tableStyles) : undefined, text: (text ?? serializeTableText(parseTableText(object.text).map(row => row.map(() => '')))).trimEnd() };
      default: return drawn;
    }
  });
}

/**
 * Réponses prêtes à l’envoi, une par tableau. Les droits se vérifient avant chaque lecture, jamais ici. Une réponse sert tant que
 * ni la révision ni les étapes masquées ne changent : la miniature cache ce que le tableau cache.
 */
export function createBoardPreviews(db, { clock = () => performance.now(), readTags = () => [], readCovers = () => [] } = {}) {
  const payloads = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0 ORDER BY created_revision, id');
  const kept = new Map();
  const accounts = new Map();
  let bytes = 0;

  function prepare(boardId, revision, covers, accountId, onSpent) {
    const start = clock();
    for (const [id, { until }] of accounts) {
      if (until > start) break;
      accounts.delete(id);
    }
    const spent = accounts.get(accountId) ?? { until: start + previewShare.window, time: 0 };
    if (spent.time >= previewShare.time) throw new RequestError(429, 'rate_limited', 'Patientez avant de relire les aperçus des tableaux.');
    accounts.set(accountId, spent);
    const scene = payloads.all(boardId).map(({ payload }) => JSON.parse(payload));
    const objects = boardPreviewObjects(concealCovered(scene, covers).objects);
    const tagColors = carriedTagColors(readTags(boardId), objects);
    const body = Buffer.from(JSON.stringify({ revision, ...packPreview(objects), ...(tagColors.length && { tagColors }) }));
    const time = clock() - start;
    spent.time += time;
    onSpent?.(time);
    return body;
  }

  function forget(boardId) {
    bytes -= kept.get(boardId)?.body.length ?? 0;
    kept.delete(boardId);
  }

  return {
    forget,
    read(boardId, revision, accountId, onSpent) {
      const covers = readCovers(boardId);
      const state = `${revision} ${covers.length ? createHash('sha256').update(JSON.stringify(covers)).digest('hex') : ''}`;
      const known = kept.get(boardId);
      forget(boardId);
      const body = known?.state === state ? known.body : prepare(boardId, revision, covers, accountId, onSpent);
      kept.set(boardId, { state, body });
      bytes += body.length;
      for (const oldest of kept.keys()) {
        if (bytes <= limits.kept) break;
        forget(oldest);
      }
      return body;
    },
  };
}
