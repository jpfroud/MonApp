/**
 * Ordre d’affichage des lignes qui mêlent l’arabe ou l’hébreu au reste, selon l’algorithme bidirectionnel d’Unicode (annexe 9), sans ses
 * caractères de contrôle explicites : ils ne changent rien ici, et le texte peint les ignore de même. Rien n’est calculé pour un texte sans
 * lettre écrite de droite à gauche : toutes les fonctions rendent alors la main dès `writesRightToLeft`.
 */
const rightToLeft = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u200f\u061c\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
export const writesRightToLeft = (text: string) => rightToLeft.test(text);

const explicitControls = /[\u202a-\u202e\u2066-\u2069]/gu;
export const withoutDirectionControls = (text: string) => text.replace(explicitControls, '');

type BidiClass = 'L' | 'R' | 'AL' | 'EN' | 'ES' | 'ET' | 'AN' | 'CS' | 'NSM' | 'BN' | 'S' | 'WS' | 'ON';
const arabicLetter = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\u061c\u08a0-\u08ff\u{1ec70}-\u{1ecbf}\u{1ed00}-\u{1ed4f}\u{1ee00}-\u{1eeff}]/u;
const hebrewLetter = /[\p{Script=Hebrew}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\u200f\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
const classes = new Map<string, BidiClass>();

function classify(sign: string): BidiClass {
  const code = sign.codePointAt(0)!;
  if (/[\p{Mn}\p{Me}]/u.test(sign)) return 'NSM';
  if (code >= 0x30 && code <= 0x39 || code >= 0x6f0 && code <= 0x6f9 || /[²³¹⁰⁴-⁹₀-₉⒈-⒛０-９\u{1d7ce}-\u{1d7ff}]/u.test(sign)) return 'EN';
  if (code >= 0x600 && code <= 0x605 || code >= 0x660 && code <= 0x669 || code === 0x66b || code === 0x66c || code === 0x6dd || code === 0x8e2
    || code >= 0x10e60 && code <= 0x10e7e) return 'AN';
  if (/[+\-⁺⁻₊₋−﬩﹢﹣＋－]/u.test(sign)) return 'ES';
  if (/[,./:\u00a0\u060c\u202f⁄﹐﹒﹕，．／：]/u.test(sign)) return 'CS';
  if (/[\p{Sc}#%°±\u066a\u0609\u060a‰‱′-‴℮№℃℉﹟﹪＃％∓]/u.test(sign)) return 'ET';
  if (sign === '\t') return 'S';
  if (/\p{Z}/u.test(sign)) return 'WS';
  if (sign === '\u200e') return 'L';
  if (sign === '\u200f') return 'R';
  if (sign === '\u061c') return 'AL';
  if (/\p{C}/u.test(sign)) return 'BN';
  // Signes propres à ces écritures dont Unicode fait des neutres.
  if (code === 0x606 || code === 0x607 || code === 0x60e || code === 0x60f || code === 0x6de || code === 0x6e9 || code === 0xfd3e || code === 0xfd3f || code >= 0x7f6 && code <= 0x7f9) return 'ON';
  if (arabicLetter.test(sign)) return 'AL';
  if (hebrewLetter.test(sign)) return 'R';
  return /[\p{L}\p{N}\p{Mc}]/u.test(sign) ? 'L' : 'ON';
}
function bidiClass(sign: string) {
  let known = classes.get(sign);
  if (!known) classes.set(sign, known = classify(sign));
  return known;
}

/** Sens d’un paragraphe : celui de sa première lettre, comme `dir="auto"`. */
export function readsRightToLeft(paragraph: string) {
  if (!writesRightToLeft(paragraph)) return false;
  for (const sign of paragraph) {
    const kind = bidiClass(sign);
    if (kind === 'L') return false;
    if (kind === 'R' || kind === 'AL') return true;
  }
  return false;
}

const brackets = '()[]{}⁅⁆⁽⁾₍₎⌈⌉⌊⌋⟦⟧⟨⟩⟪⟫⦅⦆〈〉《》「」『』【】〔〕（）［］｛｝｟｠｢｣';
const strongOf = (kind: BidiClass) => kind === 'L' ? 'L' : kind === 'R' || kind === 'EN' || kind === 'AN' ? 'R' : undefined;

/** Niveau de chaque signe UTF-16 d’un paragraphe sans saut de ligne : pair, il s’écrit de gauche à droite ; impair, de droite à gauche. */
export function bidiLevels(paragraph: string, base = readsRightToLeft(paragraph) ? 1 : 0): Uint8Array {
  const signs = Array.from(paragraph);
  const kinds = signs.map(bidiClass);
  const original = kinds.slice();
  const count = signs.length;
  const outer: 'L' | 'R' = base ? 'R' : 'L';
  // W1 à W7 ; les caractères sans largeur prennent la classe de ce qui les précède.
  let previous: BidiClass = outer, strong: BidiClass = outer;
  for (let index = 0; index < count; index++) {
    if (kinds[index] === 'NSM' || kinds[index] === 'BN') { kinds[index] = previous; continue; }
    previous = kinds[index];
  }
  for (let index = 0; index < count; index++) {
    const kind = kinds[index];
    if (kind === 'L' || kind === 'R' || kind === 'AL') strong = kind;
    else if (kind === 'EN' && strong === 'AL') kinds[index] = 'AN';
  }
  for (let index = 0; index < count; index++) if (kinds[index] === 'AL') kinds[index] = 'R';
  for (let index = 1; index < count - 1; index++) {
    const [before, kind, after] = [kinds[index - 1], kinds[index], kinds[index + 1]];
    if (before === after && (before === 'EN' && (kind === 'ES' || kind === 'CS') || before === 'AN' && kind === 'CS')) kinds[index] = before;
  }
  for (let index = 0; index < count; index++) {
    if (kinds[index] !== 'ET') continue;
    let end = index;
    while (end < count && kinds[end] === 'ET') end++;
    if (kinds[index - 1] === 'EN' || kinds[end] === 'EN') kinds.fill('EN', index, end);
    index = end - 1;
  }
  strong = outer;
  for (let index = 0; index < count; index++) {
    const kind = kinds[index];
    if (kind === 'ES' || kind === 'ET' || kind === 'CS') kinds[index] = 'ON';
    else if (kind === 'L' || kind === 'R') strong = kind;
    else if (kind === 'EN' && strong === 'L') kinds[index] = 'L';
  }
  // N0 : une paire de parenthèses prend le sens de ce qu’elle entoure.
  const open: { close: string; index: number }[] = [];
  const pairs: [number, number][] = [];
  for (let index = 0; index < count; index++) {
    if (original[index] !== 'ON' || kinds[index] !== 'ON') continue;
    const rank = brackets.indexOf(signs[index]);
    if (rank < 0) continue;
    if (rank % 2 === 0) { if (open.length === 63) break; open.push({ close: brackets[rank + 1], index }); continue; }
    for (let depth = open.length - 1; depth >= 0; depth--) {
      if (open[depth].close !== signs[index]) continue;
      pairs.push([open[depth].index, index]);
      open.length = depth;
      break;
    }
  }
  pairs.sort(([left], [right]) => left - right);
  for (const [from, to] of pairs) {
    let inside: 'L' | 'R' | undefined;
    for (let index = from + 1; index < to; index++) {
      const found = strongOf(kinds[index]);
      if (found === outer) { inside = outer; break; }
      inside ??= found;
    }
    if (!inside) continue;
    if (inside !== outer) {
      let context: 'L' | 'R' = outer;
      for (let index = from - 1; index >= 0; index--) { const found = strongOf(kinds[index]); if (found) { context = found; break; } }
      if (context !== inside) inside = outer;
    }
    for (const at of [from, to]) {
      kinds[at] = inside;
      for (let next = at + 1; next < count && original[next] === 'NSM'; next++) kinds[next] = inside;
    }
  }
  // N1, N2 : les autres neutres suivent leurs voisins s’ils s’accordent, sinon le paragraphe.
  for (let index = 0; index < count; index++) {
    if (strongOf(kinds[index])) continue;
    let end = index;
    while (end < count && !strongOf(kinds[end])) end++;
    const before = index ? strongOf(kinds[index - 1]) : outer, after = end < count ? strongOf(kinds[end]) : outer;
    kinds.fill(before === after ? before! : outer, index, end);
    index = end - 1;
  }
  // I1, I2, et L1 pour les tabulations et les blancs qui les précèdent ou finissent le paragraphe.
  const levels = kinds.map((kind): number => base ? kind === 'R' ? 1 : 2 : kind === 'L' ? 0 : kind === 'R' ? 1 : 2);
  let blank = true;
  for (let index = count - 1; index >= 0; index--) {
    if (original[index] === 'S') blank = true;
    if (blank && (original[index] === 'S' || original[index] === 'WS' || original[index] === 'BN')) levels[index] = base;
    else blank = false;
  }
  const units = new Uint8Array(paragraph.length);
  let at = 0;
  signs.forEach((sign, index) => { for (let unit = 0; unit < sign.length; unit++) units[at++] = levels[index]; });
  return units;
}

/** L2 : rangs des morceaux d’une ligne, de gauche à droite. Chacun n’a qu’un niveau. */
export function visualOrder(levels: readonly number[]): number[] {
  const order = levels.map((_, index) => index);
  const highest = Math.max(0, ...levels), lowest = levels.reduce((low, level) => level % 2 ? Math.min(low, level) : low, Infinity);
  for (let level = highest; level >= lowest; level--) {
    for (let start = 0; start < order.length; start++) {
      if (levels[order[start]] < level) continue;
      let end = start;
      while (end < order.length && levels[order[end]] >= level) end++;
      order.splice(start, end - start, ...order.slice(start, end).reverse());
      start = end;
    }
  }
  return order;
}

const joiner = '\u200d';
const joins = /^[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Mandaic}\p{Script=Nko}\p{Script=Adlam}]$/u;
/** Lettres arabes et syriaques qui ne se lient qu’à celle d’avant, et signes qui ne se lient pas. */
const joinsBackOnly = /^[\u0622-\u0625\u0627\u0629\u062f-\u0632\u0648\u0671-\u0673\u0675-\u0677\u0688-\u0699\u06c0\u06c3-\u06cb\u06cd\u06cf\u06d2\u06d3\u06d5\u06ee\u06ef\u0710\u0715-\u0719\u071e\u0728\u072a\u072c\u072f\u074d\u0759-\u075b\u076b\u076c\u0771\u0773\u0774\u0778\u0779\u08aa-\u08ac\u08ae\u08b1\u08b2\u08b9]$/u;
const neverJoins = /^[\u0621\u0674\u06d4\u060c\u061b\u061f\u06dd]$/u;
const letter = /\p{L}/u, mark = /[\p{Mn}\p{Me}]/u;

function joinsAcross(text: string, at: number) {
  let before = at - 1;
  while (before >= 0 && mark.test(text[before])) before--;
  let after = at;
  while (after < text.length && mark.test(text[after])) after++;
  const [left, right] = [text[before], text[after]];
  return Boolean(left && right && (letter.test(left) || left === '\u0640') && (letter.test(right) || right === '\u0640')
    && joins.test(left) && joins.test(right) && !joinsBackOnly.test(left) && !neverJoins.test(left) && !neverJoins.test(right));
}

/** Un morceau de mot arabe, avec de quoi garder la forme liée de ses lettres quand le reste du mot se peint à part. */
export function joinedPiece(text: string, start: number, end: number) {
  if (start >= end) return '';
  return (start > 0 && joinsAcross(text, start) ? joiner : '') + withoutDirectionControls(text.slice(start, end)) + (end < text.length && joinsAcross(text, end) ? joiner : '');
}

/** Sens de chaque ligne d’un texte simple déjà découpé : celui de son paragraphe. Rien si tout s’écrit de gauche à droite. */
export function lineDirections(text: string, lines: readonly string[]): boolean[] | undefined {
  if (!writesRightToLeft(text)) return;
  const source = text.replace(/\r\n?/gu, '\n');
  let cursor = 0, known = false;
  return lines.map(line => {
    // Tiret d’une césure, points de suspension d’un libellé coupé : ils ne sont pas dans le texte.
    const words = line.replace(/[-…]$/u, '').trim();
    const found = words ? source.indexOf(words, cursor) : cursor;
    if (found < 0) return known;
    cursor = found + words.length;
    const from = source.lastIndexOf('\n', found - 1) + 1, to = source.indexOf('\n', found);
    return known = readsRightToLeft(source.slice(from, to < 0 ? undefined : to));
  });
}

/** Morceaux d’une ligne, par exemple autour d’un lien, coupés là où le sens change et rangés de gauche à droite. */
export function directedParts<Part extends { text: string }>(parts: readonly Part[], rtl: boolean): (Part & { rtl: boolean })[] {
  const line = parts.map(({ text }) => text).join('');
  const levels = bidiLevels(line, rtl ? 1 : 0);
  const pieces: (Part & { rtl: boolean })[] = [], ranks: number[] = [];
  let start = 0;
  for (const part of parts) {
    const end = start + part.text.length;
    for (let at = start; at < end;) {
      let to = at + 1;
      while (to < end && levels[to] === levels[at]) to++;
      pieces.push({ ...part, text: joinedPiece(line, at, to), rtl: levels[at] % 2 === 1 });
      ranks.push(levels[at]);
      at = to;
    }
    start = end;
  }
  return visualOrder(ranks).map(rank => pieces[rank]);
}

/** Peint une ligne dans son sens : `rtl` indéfini ne change rien au contexte. */
export function withDirection(context: CanvasRenderingContext2D, rtl: boolean | undefined, paint: () => void) {
  if (rtl === undefined) { paint(); return; }
  const before = context.direction;
  context.direction = rtl ? 'rtl' : 'ltr';
  paint();
  context.direction = before;
}

/** Sans alignement choisi, une ligne commence du côté où elle se lit. */
export const lineAlign = <Align extends 'left' | 'center' | 'right'>(align: Align, chosen: string | null | undefined, rtl: boolean | undefined): Align | 'right' =>
  rtl && !chosen && align === 'left' ? 'right' : align;
