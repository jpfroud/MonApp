import type { jsPDF } from 'jspdf';
import type { BoardObject } from './model';

/** Une ligne écrite sur une page, à sa place dans le tableau : `x` et `y` sont le début de sa ligne d’écriture, `angle` ses degrés. */
export type PageText = { text: string; x: number; y: number; width: number; size: number; angle: number };
type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

type Clip = { box: Box; matrix: Matrix };
type Matrix = Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>;

/** Partie d’un segment, de 0 à 1, dans un cadre droit ; rien s’il passe à côté. */
function inside(from: Point, to: Point, box: Box): [start: number, end: number] | undefined {
  let start = 0, end = 1;
  for (const [origin, length, low, high] of [[from.x, to.x - from.x, box.x, box.x + box.width], [from.y, to.y - from.y, box.y, box.y + box.height]]) {
    if (Math.abs(length) < 1e-9) {
      if (origin < low || origin > high) return;
      continue;
    }
    const [near, far] = [(low - origin) / length, (high - origin) / length].sort((left, right) => left - right);
    start = Math.max(start, near);
    end = Math.min(end, far);
  }
  return start <= end ? [start, end] : undefined;
}

/**
 * Note chaque texte dessiné par `context`, coupé comme lui par les cadres de découpe : ce qui dépasse ne se voit pas sur l’image.
 * `origin` est le coin de l’image dans le tableau, `scale` ses pixels par unité.
 */
export function recordTexts(context: CanvasRenderingContext2D, origin: Point, scale: number) {
  const { fillText, save, restore, beginPath, rect, roundRect, clip } = context;
  let texts: PageText[] = [];
  let clips: Clip[] = [];
  const saved: Clip[][] = [];
  let path: Clip | undefined;
  context.save = () => { save.call(context); saved.push([...clips]); };
  context.restore = () => { restore.call(context); clips = saved.pop() ?? clips; };
  context.beginPath = () => { beginPath.call(context); path = undefined; };
  const boxed = (x: number, y: number, width: number, height: number) => { path = { box: { x, y, width, height }, matrix: context.getTransform() }; };
  context.rect = (x, y, width, height) => { rect.call(context, x, y, width, height); boxed(x, y, width, height); };
  context.roundRect = (x: number, y: number, width: number, height: number, radii?: number | DOMPointInit | (number | DOMPointInit)[]) => {
    roundRect.call(context, x, y, width, height, radii);
    boxed(x, y, width, height);
  };
  context.clip = ((...rule: Parameters<typeof clip>) => {
    clip.apply(context, rule);
    if (!rule.length && path) clips.push(path);
  }) as CanvasRenderingContext2D['clip'];

  context.fillText = (text, x, y, limit) => {
    if (limit === undefined) fillText.call(context, text, x, y);
    else fillText.call(context, text, x, y, limit);
    const size = Number(/([\d.]+)px/u.exec(context.font)?.[1]);
    if (!text.trim() || !size || context.globalAlpha < 0.05 || faint(context.fillStyle)) return;
    const natural = context.measureText(text).width, width = Math.min(limit ?? Infinity, natural);
    const left = context.textAlign === 'center' ? x - width / 2 : context.textAlign === 'right' ? x - width : x;
    const base = context.textBaseline === 'middle' ? y + size * 0.35 : y;
    const matrix = context.getTransform(), { a, b, c, d, e, f } = matrix;
    let [start, end] = [0, 1];
    for (const { box, matrix: { a: ka, b: kb, c: kc, d: kd, e: ke, f: kf } } of clips) {
      const determinant = ka * kd - kb * kc;
      const [from, to] = [left, left + width].map(across => {
        const pageX = a * across + c * (base - size * 0.3) + e - ke, pageY = b * across + d * (base - size * 0.3) + f - kf;
        return { x: (kd * pageX - kc * pageY) / determinant, y: (ka * pageY - kb * pageX) / determinant };
      });
      const part = inside(from, to, box);
      if (!part) return;
      [start, end] = [Math.max(start, part[0]), Math.min(end, part[1])];
    }
    if (start >= end) return;
    const measure = (length: number) => context.measureText(text.slice(0, length)).width;
    /** Première longueur de texte qui atteint cette largeur. */
    const reaches = (goal: number) => {
      let low = 0, high = text.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (measure(middle) >= goal) high = middle;
        else low = middle + 1;
      }
      return low;
    };
    // Une police un peu plus large que prévu ne coupe pas la dernière lettre d’une ligne.
    const slack = size * 0.3;
    const first = start * natural > slack ? reaches(start * natural - slack / 2) : 0;
    const last = (1 - end) * natural > slack ? reaches(end * natural + slack / 2) - 1 : text.length;
    const kept = text.slice(first, last).replace(/\p{Cs}/gu, '');
    if (last <= first || !kept.trim()) return;
    const ratio = width / natural, begin = left + (first ? measure(first) * ratio : 0);
    const zoom = Math.hypot(a, b) / scale;
    texts.push({ text: kept, x: (a * begin + c * base + e) / scale + origin.x, y: (b * begin + d * base + f) / scale + origin.y,
      width: (first || last < text.length ? context.measureText(kept).width * ratio : width) * zoom, size: size * zoom, angle: Math.atan2(b, a) * 180 / Math.PI });
  };
  return {
    /** Les textes notés depuis le dernier appel. */
    take() {
      const taken = texts;
      texts = [];
      return taken;
    },
  };
}

/** Le cadre droit d’une ligne, un peu en retrait de ses lettres : un voisin qui l’effleure ne la cache pas. */
export function textBox({ x, y, width, size, angle }: PageText): Box {
  const turn = angle * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
  const corners = [[0, -size * 0.6], [width, -size * 0.6], [0, 0], [width, 0]].map(([across, down]) => [x + across * cos - down * sin, y + across * sin + down * cos]);
  const left = Math.min(...corners.map(([corner]) => corner)), top = Math.min(...corners.map(([, corner]) => corner));
  return { x: left, y: top, width: Math.max(...corners.map(([corner]) => corner)) - left, height: Math.max(...corners.map(([, corner]) => corner)) - top };
}

/** Le milieu d’une ligne range son texte dans une seule des images d’une grande page. */
export function textInside(text: PageText, area: Box) {
  const box = textBox(text), x = box.x + box.width / 2, y = box.y + box.height / 2;
  return x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;
}

/** Une ligne entière dans la page ; à cheval sur le bord, une partie ne se verrait pas. */
export function textWithin(text: PageText, area: Box) {
  const box = textBox(text);
  return box.x >= area.x && box.x + box.width <= area.x + area.width && box.y >= area.y && box.y + box.height <= area.y + area.height;
}

/** Une encre transparente, telle que le canevas la relit. */
const faint = (ink: CanvasRenderingContext2D['fillStyle']) => typeof ink === 'string' && Number(/^rgba\(.*,\s*([\d.e-]+)\)$/u.exec(ink)?.[1] ?? 1) < 0.05;

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Le fond blanc du libellé d’une liaison cache ce qu’il recouvre. */
export function labelCovers(label: PageText) {
  const { x, y, width, height } = textBox(label), pad = label.size;
  const back = { x: x - pad, y: y - pad, width: width + 2 * pad, height: height + 2 * pad };
  return (text: PageText) => overlaps(textBox(text), back);
}

/** Essais au plus par image. Au-delà, un texte est tenu pour caché : le fichier part sans lui, et la page ne se fige pas. */
export const coverBudget = () => ({ left: 5_000_000 });

/**
 * Un objet posé par-dessus peut cacher un texte : l’image le tait, le fichier aussi. Dans le doute, il est tenu pour caché. Un trait fin
 * ne cache rien, ni l’intérieur d’une forme sans fond. Un trait de crayon opaque compte là où il passe ; une ligne épaisse, dans tout son
 * cadre, `outline`. `background` : l’objet peint un fond derrière ses mots.
 */
export function hidesTexts(object: BoardObject, outline: Box, budget: { left: number }, background = false): ((box: Box, size?: number) => boolean) | undefined {
  const { type, opacity = 1, fill, strokeWidth = 2 } = object;
  if (!opacity || type === 'text' && !background) return;
  const line = type === 'line' || type === 'connector' || type === 'arrow';
  const covers = (box: Box) => budget.left-- <= 0 || overlaps(box, outline);
  // Le cadre droit d’un texte penché est bien plus haut que ses lettres : c’est leur taille qui compte.
  if (line) return strokeWidth >= 3 || background ? (box, size = box.height / 0.6) => covers(box) && (background || strokeWidth >= size * 0.24) : undefined;
  if (type === 'pen' && object.points?.length && !object.rotation) {
    if (opacity < 0.9) return;
    const points = object.points, reach = strokeWidth / 2;
    return box => {
      if (!covers(box)) return false;
      budget.left -= points.length;
      if (budget.left <= 0) return true;
      const area = { x: box.x - object.x - reach, y: box.y - object.y - reach, width: box.width + 2 * reach, height: box.height + 2 * reach };
      return points.some((point, index) => inside(points[index - 1] ?? point, point, area));
    };
  }
  if (background) return covers;
  // Les autres types peignent toujours un fond, quel que soit leur `fill`.
  if ((type === 'rect' || type === 'ellipse' || type === 'frame') && (fill === 'none' || fill === 'transparent' || fill && /^#[\da-f]{6}00$/iu.test(fill))) {
    if (!(strokeWidth >= 3)) return;
    // Seul le contour cache. Le cadre d’une ellipse ou d’un losange ne dit pas où il passe : tout l’objet compte alors.
    if (type !== 'rect' || object.rotation || object.shape && !/rectangle$/u.test(object.shape)) return covers;
    const inner = { x: outline.x + 2 * strokeWidth, y: outline.y + 2 * strokeWidth, width: outline.width - 4 * strokeWidth, height: outline.height - 4 * strokeWidth };
    return box => covers(box) && !(box.x >= inner.x && box.y >= inner.y && box.x + box.width <= inner.x + inner.width && box.y + box.height <= inner.y + inner.height);
  }
  return covers;
}

// Les lettres des polices que tout lecteur de PDF possède : le français et l’ouest de l’Europe.
const commonLetters = /^[\u0020-\u007e\u00a0-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]*$/u;
/** Espaces insécables et fines : une recherche tapée au clavier les trouve sous une espace ordinaire. */
const plainSpaces = (text: string) => text.normalize('NFC').replace(/[\u00a0\u2000-\u200a\u202f]/gu, ' ');
export const needsWideFont = (texts: Iterable<PageText>) => [...texts].some(({ text }) => !commonLetters.test(plainSpaces(text)));

/** Une police qui sait plus d’alphabets ; `keeps` dit quels caractères elle connaît. */
export type WideFont = { select: (pdf: jsPDF) => void; keeps: (character: string) => boolean };

/** Écrit sur la page en cours des textes qui se cherchent et se copient sans se voir : l’image les montre déjà. `scale` : points par unité du tableau. */
export function drawPdfTexts(pdf: jsPDF, texts: Iterable<PageText>, page: { x: number; y: number; w: number; h: number }, scale: number, wide?: WideFont) {
  const area = { x: page.x, y: page.y, width: page.w, height: page.h };
  const placed = new Set<string>();
  for (const written of texts) {
    if (!textWithin(written, area)) continue;
    const { text, x, y, width, size, angle } = written;
    // Deux images voisines se recouvrent : une ligne à leur jonction se note dans les deux.
    const key = JSON.stringify([text, ...[x, y, size, angle].map(value => Math.round(value * 10))]);
    if (placed.has(key)) continue;
    placed.add(key);
    let value = plainSpaces(text);
    if (commonLetters.test(value)) pdf.setFont('helvetica', 'normal');
    else {
      value = [...value].filter(character => wide ? wide.keeps(character) : commonLetters.test(character)).join('');
      if (!value.trim()) continue;
      if (wide) wide.select(pdf);
      else pdf.setFont('helvetica', 'normal');
    }
    pdf.setFontSize(size * scale);
    // jsPDF rapproche certaines lettres quand il mesure, jamais quand il écrit.
    const natural = pdf.getStringUnitWidth(value, { doKerning: false }) * size * scale;
    if (!(natural > 0) || !(width > 0)) continue;
    // La sélection du lecteur suit les lettres dessinées, dont la police n’a pas la même largeur.
    pdf.text(value, (x - page.x) * scale, (y - page.y) * scale, { renderingMode: 'invisible', angle: -angle, horizontalScale: width * scale / natural });
  }
}
