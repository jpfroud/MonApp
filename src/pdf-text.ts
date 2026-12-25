import type { jsPDF } from 'jspdf';
import type { BoardObject } from './model';

/** Une ligne écrite sur une page, à sa place dans le tableau : `x` et `y` sont le début de sa ligne d’écriture, `angle` ses degrés. */
export type PageText = { text: string; x: number; y: number; width: number; size: number; angle: number };
type Box = { x: number; y: number; width: number; height: number };

/** Note chaque texte dessiné par `context`. `origin` est le coin de l’image dans le tableau, `scale` ses pixels par unité. */
export function recordTexts(context: CanvasRenderingContext2D, origin: { x: number; y: number }, scale: number) {
  const write = context.fillText;
  let texts: PageText[] = [];
  context.fillText = (text, x, y, limit) => {
    if (limit === undefined) write.call(context, text, x, y);
    else write.call(context, text, x, y, limit);
    const size = Number(/([\d.]+)px/u.exec(context.font)?.[1]);
    if (!text.trim() || !size || !context.globalAlpha) return;
    const width = Math.min(limit ?? Infinity, context.measureText(text).width);
    const left = context.textAlign === 'center' ? x - width / 2 : context.textAlign === 'right' ? x - width : x;
    const base = context.textBaseline === 'middle' ? y + size * 0.35 : y;
    const { a, b, c, d, e, f } = context.getTransform();
    const zoom = Math.hypot(a, b) / scale;
    texts.push({ text, x: (a * left + c * base + e) / scale + origin.x, y: (b * left + d * base + f) / scale + origin.y,
      width: width * zoom, size: size * zoom, angle: Math.atan2(b, a) * 180 / Math.PI });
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

/**
 * Un objet posé par-dessus peut cacher un texte : l’image le tait, le fichier aussi. Les lignes et les branches ne cachent rien ; une
 * forme sans fond non plus. Un trait de crayon opaque compte là où il passe, `outline` étant le cadre de l’objet.
 */
export function hidesTexts(object: BoardObject, outline: Box, background = false): ((box: Box) => boolean) | undefined {
  const { type, opacity = 1, fill } = object;
  if (!opacity || type === 'line' || type === 'connector' || type === 'text' && !background) return;
  const inside = (box: Box) => box.x < outline.x + outline.width && box.x + box.width > outline.x
    && box.y < outline.y + outline.height && box.y + box.height > outline.y;
  if (type === 'pen' && object.points?.length && !object.rotation) {
    if (opacity < 0.9) return;
    const points = object.points, reach = (object.strokeWidth ?? 2) / 2;
    return box => inside(box) && points.some((point, index) => crosses(points[index - 1] ?? point, point, {
      x: box.x - object.x - reach, y: box.y - object.y - reach, width: box.width + 2 * reach, height: box.height + 2 * reach }));
  }
  if (type !== 'image' && type !== 'table' && type !== 'sticky' && (fill === 'none' || fill === 'transparent' || fill && /^#[\da-f]{6}00$/iu.test(fill))) return;
  return inside;
}

/** Vrai quand un segment touche un cadre droit. */
function crosses(from: { x: number; y: number }, to: { x: number; y: number }, box: Box) {
  let start = 0, end = 1;
  for (const [origin, length, low, high] of [[from.x, to.x - from.x, box.x, box.x + box.width], [from.y, to.y - from.y, box.y, box.y + box.height]]) {
    if (!length) {
      if (origin < low || origin > high) return false;
      continue;
    }
    const [near, far] = [(low - origin) / length, (high - origin) / length].sort((left, right) => left - right);
    start = Math.max(start, near);
    end = Math.min(end, far);
  }
  return start <= end;
}

// Les lettres des polices que tout lecteur de PDF possède : le français et l’ouest de l’Europe.
const commonLetters = /^[\u0020-\u007e\u00a0-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]*$/u;
/** Espaces insécables et fines : une recherche tapée au clavier les trouve sous une espace ordinaire. */
const plainSpaces = (text: string) => text.normalize('NFC').replace(/[\u00a0\u2000-\u200a\u202f]/gu, ' ');
export const needsWideFont = (texts: Iterable<PageText>) => [...texts].some(({ text }) => !commonLetters.test(plainSpaces(text)));

/** Une police qui sait plus d’alphabets ; `keeps` dit quels caractères elle connaît. */
export type WideFont = { select: (pdf: jsPDF) => void; keeps: (character: string) => boolean };

/** Écrit sur la page en cours des textes qui se cherchent et se copient sans se voir : l’image les montre déjà. `scale` : points par unité du tableau. */
export function drawPdfTexts(pdf: jsPDF, texts: Iterable<PageText>, origin: { x: number; y: number }, scale: number, wide?: WideFont) {
  for (const { text, x, y, width, size, angle } of texts) {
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
    pdf.text(value, (x - origin.x) * scale, (y - origin.y) * scale, { renderingMode: 'invisible', angle: -angle, horizontalScale: width * scale / natural });
  }
}
