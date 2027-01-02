import { wrapsBetweenCharacters } from '../word-breaks.ts';
import type { TextMark } from './marks.ts';

/** Une ligne d’écriture : `u` le long du texte, `v` en travers, dans un repère tourné comme lui. */
export type Piece = { text: string; bold: boolean; italic: boolean; color: string; underline?: boolean; strike?: boolean; link?: string };
export type TextLine = { angle: number; size: number; u0: number; u1: number; v: number; op: number; pieces: Piece[]; /** Largeur du premier mot. */ word: number; open: boolean; alpha: number; /** Repère du texte, quand le PDF en donne un à chacun. */ home?: string };
export type TextBlock = { lines: TextLine[]; angle: number; size: number };

/** Le plus grand : sans étaler un tableau de cent mille valeurs dans un appel. */
export const most = (values: readonly number[]) => values.reduce((top, value) => Math.max(top, value), -Infinity);

const local = (x: number, y: number, angle: number) => {
  const turn = angle * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
  return { u: x * cos + y * sin, v: y * cos - x * sin };
};
export const onBoard = (u: number, v: number, angle: number) => {
  const turn = angle * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
  return { x: u * cos - v * sin, y: u * sin + v * cos };
};
const sameAngle = (a: number, b: number) => Math.abs(((a - b + 180) % 360 + 360) % 360 - 180) < 1;
export const lineText = ({ pieces }: TextLine) => pieces.map(({ text }) => text).join('');

/** Morceaux rangés comme on les lit, ligne après ligne : un PDF les peint parfois dans un autre ordre. */
export function inReadingOrder(marks: readonly TextMark[]): TextMark[] {
  const rows: { v: number; size: number; angle: number; items: { u: number; mark: TextMark }[] }[] = [];
  const placed = marks.map(mark => ({ mark, ...local(mark.x, mark.y, mark.angle) })).sort((a, b) => a.v - b.v);
  for (const { mark, u, v } of placed) {
    const row = rows.at(-1);
    if (row && sameAngle(row.angle, mark.angle) && v - row.v < 0.3 * Math.max(row.size, mark.size)) row.items.push({ u, mark });
    else rows.push({ v, size: mark.size, angle: mark.angle, items: [{ u, mark }] });
  }
  return rows.flatMap(({ items }) => items.sort((a, b) => a.u - b.u).map(({ mark }) => mark));
}

/** Réunit les morceaux d’une même ligne, qu’un générateur écrit mot à mot ou lettre à lettre. */
export function joinLines(marks: readonly TextMark[], decorated: (mark: TextMark) => TextMark[] | undefined, looks: (mark: TextMark) => Pick<Piece, 'underline' | 'strike' | 'link'> = () => ({}), /** Chaque texte a son repère : deux voisins ne se réunissent pas. */ homes = false, recall = 16): TextLine[] {
  const lines: TextLine[] = [];
  for (const whole of marks) for (const mark of decorated(whole) ?? [whole]) {
    const { u, v } = local(mark.x, mark.y, mark.angle), end = u + mark.width;
    const piece: Piece = { text: mark.text, bold: mark.bold, italic: mark.italic, color: mark.color, ...looks(mark) };
    let line: TextLine | undefined;
    for (let index = lines.length - 1; index >= Math.max(0, lines.length - recall) && !line; index -= 1) {
      const known = lines[index], size = Math.max(known.size, mark.size);
      if (homes && known.home !== mark.home) continue;
      if (sameAngle(known.angle, mark.angle) && Math.abs(known.v - v) < 0.3 * size && u - known.u1 < size && u - known.u1 > -0.4 * size) line = known;
    }
    if (!line) { lines.push({ angle: mark.angle, size: mark.size, u0: u, u1: end, v, op: mark.op, pieces: [piece], word: mark.word, open: mark.open, alpha: mark.alpha, ...(homes && { home: mark.home }) }); continue; }
    const last = line.pieces.at(-1)!;
    if (u - line.u1 > 0.15 * line.size && !/\s$/u.test(last.text) && !/^\s/u.test(piece.text)) {
      // L’espace devinée reste hors du passage souligné.
      if (piece.underline || piece.strike) last.text += ' ';
      else piece.text = ' ' + piece.text;
    }
    if (last.bold === piece.bold && last.italic === piece.italic && last.color === piece.color && last.underline === piece.underline && last.strike === piece.strike && last.link === piece.link) last.text += piece.text;
    else line.pieces.push(piece);
    if (mark.width > 0 && mark.size > line.size) line.size = mark.size;
    if (line.open && u - line.u1 <= 0.15 * line.size) { line.word = u - line.u0 + mark.word; line.open = mark.open; }
    else line.open = false;
    line.u1 = Math.max(line.u1, end);
    line.op = Math.max(line.op, mark.op);
  }
  return lines.filter(line => lineText(line).trim());
}

/** Range des lignes libres en paragraphes : même taille, même inclinaison, une ligne sous l’autre, alignées d’un côté ou au milieu. */
export function joinBlocks(lines: readonly TextLine[], recall = 6): TextBlock[] {
  const blocks: TextBlock[] = [];
  for (const line of lines) {
    const block = blocks.slice(-recall).reverse().find(({ lines: known, size, angle }) => {
      const last = known.at(-1)!, step = line.v - last.v;
      if (!sameAngle(angle, line.angle) || Math.max(size, line.size) > 1.12 * Math.min(size, line.size) || step < 0.7 * size || step > 1.75 * size) return false;
      if (line.u0 > last.u1 || line.u1 < last.u0) return false;
      const slack = 0.5 * size;
      return Math.abs(line.u0 - last.u0) < slack || Math.abs(line.u1 - last.u1) < slack || Math.abs(line.u0 + line.u1 - last.u0 - last.u1) < 2 * slack;
    });
    if (block) block.lines.push(line);
    else blocks.push({ lines: [line], angle: line.angle, size: line.size });
  }
  return blocks;
}

const bullet = /^\s*(?:[•◦▪‣·–-]\s|\d{1,3}[.)]\s)/u;

export type Written = { text: string; align: 'left' | 'center' | 'right'; size: number; color: string; bold: boolean; italic: boolean;
  runs: { start: number; end: number; bold?: boolean; italic?: boolean; underline?: boolean; strikethrough?: boolean; color?: string; link?: string }[] };

/**
 * Écrit un bloc comme une personne l’aurait tapé. Un PDF ne dit pas si une ligne finit par un retour ou faute de place :
 * si le premier mot suivant n’aurait pas tenu, la ligne est tenue pour coupée par la largeur. `room` : largeur offerte.
 */
export function writeBlock(lines: readonly TextLine[], room?: number): Written {
  const widest = most(lines.map(({ u0, u1 }) => u1 - u0)), limit = Math.max(widest, room ?? 0);
  const weights = { bold: 0, italic: 0, all: 0 }, colors = new Map<string, number>(), sizes = new Map<number, number>();
  const parts: Piece[] = [];
  let before: TextLine | undefined;
  for (const line of lines) {
    const pieces = line.pieces.map(piece => ({ ...piece }));
    pieces[0].text = pieces[0].text.trimStart();
    pieces.at(-1)!.text = pieces.at(-1)!.text.trimEnd();
    if (before) {
      const written = lineText(line), last = parts.at(-1)!.text.at(-1) ?? '';
      // Le chinois et le japonais passent à la ligne entre deux signes, sans espace.
      const signs = wrapsBetweenCharacters(last + (written.trimStart()[0] ?? ''));
      const full = before.u1 - before.u0 + (signs ? line.size : 0.2 * before.size + line.word) > limit * (room ? 0.985 : 1.0001);
      // Sans cadre autour, deux lignes ne prouvent pas une largeur : mieux vaut garder la coupure que l’on voit.
      const wrapped = full && (room !== undefined || lines.length > 2) && !bullet.test(written) && line.v - before.v < 1.75 * before.size;
      const beside = Math.abs(line.v - before.v) < 0.3 * before.size;
      const empty = Math.min(3, Math.max(0, Math.round((line.v - before.v) / (1.3 * before.size)) - 1));
      parts.at(-1)!.text += beside ? '  ' : wrapped ? signs ? '' : ' ' : '\n'.repeat(1 + empty);
    }
    for (const piece of pieces) {
      const length = piece.text.length;
      weights.all += length;
      if (piece.bold) weights.bold += length;
      if (piece.italic) weights.italic += length;
      colors.set(piece.color, (colors.get(piece.color) ?? 0) + length);
      const size = Math.round(line.size * 10) / 10;
      sizes.set(size, (sizes.get(size) ?? 0) + length);
      parts.push(piece);
    }
    before = line;
  }
  const usual = <T>(counts: Map<T, number>) => [...counts].reduce((best, entry) => entry[1] > best[1] ? entry : best)[0];
  const main = { bold: weights.bold > weights.all / 2, italic: weights.italic > weights.all / 2, color: usual(colors) };
  const starts = lines.map(({ u0 }) => u0), ends = lines.map(({ u1 }) => u1), middles = lines.map(({ u0, u1 }) => (u0 + u1) / 2);
  const spread = (values: number[]) => most(values) + most(values.map(value => -value));
  const align = lines.length === 1 || spread(starts) <= Math.min(spread(middles), spread(ends)) + 0.01 ? 'left' : spread(middles) <= spread(ends) ? 'center' : 'right';
  const runs: Written['runs'] = [];
  let text = '';
  for (const { text: written, bold, italic, underline, strike, color, link } of parts) {
    const start = text.length;
    text += written;
    // Le retour à la ligne qui suit un lien n’en fait pas partie.
    const run = { start, end: link ? start + written.trimEnd().length : text.length, ...(bold !== main.bold && { bold }), ...(italic !== main.italic && { italic }),
      ...(underline && { underline }), ...(strike && { strikethrough: true }), ...(color !== main.color && { color }), ...(link && { link }) };
    if (Object.keys(run).length > 2 && run.end > start) runs.push(run);
  }
  return { text, align, size: usual(sizes), ...main, runs };
}
