import { boardRichTextLimits, normalizeEditableLabelFormat, type BoardLabelTextFormat, type BoardRichTextListLine,
  type BoardRichTextRun } from '../server/board-rich-text.mjs';
import { normalizeObjectLink } from '../server/object-link.mjs';
import { repairBoardRichTextList } from './board-rich-text-draft.ts';
import { pasteSize } from './paste-size.ts';
import { parseBoardRichTextMarkdownLine } from './board-rich-text-markdown.ts';
import { sharedLink, withoutSecretLinks } from './links/link-card.ts';
import { addressEnd, splitWebAddresses } from './links/web-address.ts';

/**
 * Texte mis en forme venu d’un traitement de texte, d’une page web ou écrit en Markdown.
 * Du HTML, on ne lit qu’une liste fermée de balises et quatre réglages (gras, italique, souligné, barré) : ni style, ni image, ni adresse chargée.
 */
type Style = Omit<BoardRichTextRun, 'start' | 'end'>;
export type StyledLine = { text: string; runs: BoardRichTextRun[]; heading?: 1 | 2 | 3;
  /** Ligne de code : son retrait compte. */
  indented?: true; list?: { kind: BoardRichTextListLine['kind']; depth: number; number: number; continuation?: true } };
export type StyledText = { text: string; lines: StyledLine[] };

/** Ce que le tableau sait garder ; absent, il ne garde aucune mise en forme. */
export type StyledSupport = { lists: boolean; links: boolean };

export const styledHtmlLimit = 2 * 1024 * 1024;
const elementLimit = 50_000;
const depthLimit = 200;

/** Ce qu’une page ne montre pas comme du texte. */
export const ignored = new Set(['head', 'style', 'script', 'title', 'meta', 'link', 'template', 'noscript', 'object', 'iframe', 'svg', 'math', 'select', 'textarea', 'button', 'audio', 'video', 'canvas', 'img']);
const blocks = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'tr', 'td', 'th', 'ul']);

const styleKeys = ['family', 'bold', 'italic', 'underline', 'strikethrough', 'color', 'link'] as const;
const sameStyle = (left: Style, right: Style) => styleKeys.every(key => left[key] === right[key]);

function addRun(runs: BoardRichTextRun[], start: number, end: number, style: Style) {
  if (start >= end || !Object.keys(style).length) return;
  const last = runs.at(-1);
  if (last?.end === start && sameStyle(last, style)) last.end = end;
  else runs.push({ start, end, ...style });
}

/** Ajoute un réglage à un passage, sans rien retirer de ceux qui s’y trouvent. */
function overlay(runs: readonly BoardRichTextRun[], start: number, end: number, style: Style) {
  const result: BoardRichTextRun[] = [];
  const edges = [...new Set([start, end, ...runs.flatMap(run => [run.start, run.end])])].sort((a, b) => a - b);
  for (let index = 1; index < edges.length; index += 1) {
    const [from, to] = [edges[index - 1], edges[index]];
    const { start: _start, end: _end, ...own } = runs.find(run => run.start <= from && run.end >= to) ?? { start: 0, end: 0 };
    addRun(result, from, to, from >= start && to <= end ? { ...own, ...style } : own);
  }
  return result;
}

function shifted(runs: readonly BoardRichTextRun[], by: number, length: number) {
  return runs.flatMap(run => {
    const start = Math.max(0, run.start + by), end = Math.min(length, run.end + by);
    return start < end ? [{ ...run, start, end }] : [];
  });
}

/** Retire les blancs du bord, masque les invitations et rend cliquables les adresses écrites en clair. */
function finishLine(line: StyledLine, origin: string): StyledLine {
  const raw = line.text.replace(/[\t\r\n\u2028\u2029]/gu, ' ').replace(/\p{Cs}/gu, '\ufffd');
  const indented = line.indented ? raw.trimEnd() : raw.trim();
  const text = withoutSecretLinks(indented, origin);
  let runs: readonly BoardRichTextRun[] = text === indented ? shifted(line.runs, line.indented ? 0 : raw.trimStart().length - raw.length, text.length) : [];
  // Au-delà, aucun texte ne garde de mise en forme.
  if (text.length <= boardRichTextLimits.text && runs.length <= boardRichTextLimits.runs) {
    let offset = 0;
    let added = 0;
    for (const { text: part, href } of splitWebAddresses(text)) {
      const start = offset;
      offset += part.length;
      const link = href && linkOf(href, origin);
      if (!link || runs.some(run => run.link && run.start < offset && run.end > start)) continue;
      if ((added += 1) > boardRichTextLimits.links) break;
      runs = overlay(runs, start, offset, { link });
    }
  }
  if (line.heading && text && runs.length <= boardRichTextLimits.runs) runs = overlay(runs, 0, text.length, { bold: true });
  return { ...line, text, runs: [...runs] };
}

function finish(lines: StyledLine[], origin: string): StyledText | undefined {
  const finished = lines.map(line => finishLine(line, origin));
  while (finished[0]?.text === '') finished.shift();
  while (finished.at(-1)?.text === '') finished.pop();
  // Une adresse seule écrite en clair ne suffit pas : le collage ordinaire sait déjà en faire un lien.
  if (!finished.some(({ runs, heading, list }) => heading || list || runs.some(({ link, start, end, ...style }) => Object.keys(style).length > 0))
    && !lines.some(({ runs }) => runs.some(({ link }) => link))) return;
  return { text: finished.map(({ text }) => text).join('\n'), lines: finished };
}

function linkOf(href: string | null, origin: string) {
  const link = href ? normalizeObjectLink(href.trim()) : undefined;
  return link && sharedLink(link, origin);
}

/** Word écrit ses listes en paragraphes : le niveau est dans le style, la puce dans un passage à ignorer. */
const wordList = (style: string) => style.split(';').find(part => /^\s*mso-list\s*:/iu.test(part)) ?? '';
const wordLevel = (style: string) => /\blevel(\d)/iu.exec(wordList(style))?.[1];
const wordMarker = (style: string) => /:\s*ignore\b/iu.test(wordList(style));
/** La puce ouvre le paragraphe : elle se cherche dans ses premiers éléments seulement. */
function markerText(paragraph: Element) {
  const inside = paragraph.getElementsByTagName('*');
  for (let index = 0; index < Math.min(8, inside.length); index += 1) {
    if (wordMarker(styleOf(inside[index]))) return (inside[index].textContent ?? '').trim();
  }
  return '';
}

/** Un style se lit comme du texte, jamais appliqué ; au-delà de cette longueur, il ne vient plus d’un traitement de texte. */
const styleOf = (element: Element) => (element.getAttribute('style') ?? '').slice(0, 4096);

/** Masqué dans la page copiée : la personne ne l’a pas vu. */
export const unseen = (element: Element) => element.hasAttribute('hidden') || /(?:^|;)\s*display\s*:\s*none/iu.test(styleOf(element));

function inlineStyle(element: Element, name: string, inherited: Style, origin: string): Style {
  const next = { ...inherited };
  const style = styleOf(element);
  const weight = /(?:^|;)\s*font-weight\s*:\s*(\w+)/iu.exec(style)?.[1].toLowerCase();
  const slant = /(?:^|;)\s*font-style\s*:\s*(\w+)/iu.exec(style)?.[1].toLowerCase();
  if (name === 'b' || name === 'strong') next.bold = true;
  if (name === 'i' || name === 'em' || name === 'cite') next.italic = true;
  if (name === 's' || name === 'strike' || name === 'del' || /(?:^|;)\s*text-decoration(?:-line)?\s*:[^;]*line-through/iu.test(style)) next.strikethrough = true;
  if (name === 'code' || name === 'kbd' || name === 'samp' || name === 'tt') next.family = 'mono';
  // Un lien se voit déjà : le souligné que les logiciels lui ajoutent n’est pas un choix de la personne.
  if (!next.link && (name === 'u' || name === 'ins' || /(?:^|;)\s*text-decoration(?:-line)?\s*:[^;]*underline/iu.test(style))) next.underline = true;
  // Google Docs enveloppe tout dans un « b » qui n’est pas gras.
  if (weight) { if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) next.bold = true; else delete next.bold; }
  if (slant) { if (slant === 'italic' || slant === 'oblique') next.italic = true; else delete next.italic; }
  if (name === 'a') {
    const link = linkOf(element.getAttribute('href'), origin);
    if (link) { next.link = link; delete next.underline; }
  }
  return next;
}

export function readStyledHtml(html: string, origin: string): StyledText | undefined {
  if (!html || html.length > styledHtmlLimit || !/<(?:h[1-6]|b|strong|i|em|u|ins|a|s|del|strike|li|blockquote|code|pre)[\s>]|font-(?:weight|style)|line-through|underline|mso-list/iu.test(html)) return;
  // Ce document reste inerte : ni script, ni image, ni adresse chargée.
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  // Un tableau garde ses lignes et ses colonnes : le collage ordinaire s’en charge.
  if (body.querySelector('td + td, th + td, th + th') || body.getElementsByTagName('*').length > elementLimit) return;

  const lines: StyledLine[] = [];
  let line: StyledLine | undefined;
  type Block = Pick<StyledLine, 'heading' | 'list'>;
  let block: Block = {};
  let itemStarted = false;
  let spaced = true;
  let tooDeep = false;
  const open = () => {
    if (!line) {
      line = { text: '', runs: [], ...block, ...(itemStarted && block.list && { list: { ...block.list, continuation: true } }) };
      if (block.list) itemStarted = true;
      lines.push(line);
    }
    return line;
  };
  const write = (value: string, style: Style, preserved: boolean) => {
    for (const [index, piece] of (preserved ? value.split('\n') : [value]).entries()) {
      if (index) { open(); line = undefined; }
      let text = preserved ? piece.replace(/\t/gu, '    ') : piece.replace(/[ \t\r\n\f]+/gu, ' ');
      if (!preserved && (!line || spaced)) text = text.replace(/^ /u, '');
      if (!text) continue;
      const target = open();
      if (preserved) target.indented = true;
      addRun(target.runs, target.text.length, target.text.length + text.length, style);
      target.text += text;
      spaced = text.endsWith(' ');
    }
  };

  function visit(node: Node, style: Style, context: { preserved: boolean; quote: boolean; lists: { kind: BoardRichTextListLine['kind']; count: number }[]; level: number }) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (context.preserved || node.nodeValue?.trim() || line) write(node.nodeValue ?? '', context.quote ? { italic: true, ...style } : style, context.preserved);
      return;
    }
    if (!(node instanceof Element)) return;
    if (context.level > depthLimit) { tooDeep = true; return; }
    const name = node.localName;
    const css = styleOf(node);
    if (ignored.has(name) || wordMarker(css) || unseen(node)) return;
    if (name === 'br') {
      open();
      line = undefined;
      return;
    }
    const next = { ...context, level: context.level + 1 };
    if (name === 'pre' || blocks.has(name) && /(?:^|;)\s*white-space\s*:\s*pre\s*(?:;|$)/iu.test(css)) next.preserved = true;
    if (name === 'blockquote') next.quote = true;
    if (name === 'ul' || name === 'ol') next.lists = [...context.lists, { kind: name === 'ol' ? 'ordered' : 'bullet', count: Number(node.getAttribute('start')) > 1 ? Number(node.getAttribute('start')) - 1 : 0 }];
    if (!blocks.has(name)) {
      for (const child of node.childNodes) visit(child, inlineStyle(node, name, style, origin), next);
      return;
    }
    line = undefined;
    const [before, started] = [block, itemStarted];
    const heading = /^h([1-6])$/u.exec(name)?.[1] ?? (/\bMsoTitle\b/u.test(node.className) ? '1' : undefined);
    const level = wordLevel(css);
    if (heading) block = { heading: Math.min(3, Number(heading)) as StyledLine['heading'] };
    else if (name === 'li') {
      const list = next.lists.at(-1) ?? { kind: 'bullet', count: 0 };
      list.count += 1;
      block = { list: { kind: list.kind, depth: Math.min(boardRichTextLimits.listDepth, Math.max(1, next.lists.length)), number: list.count } };
      itemStarted = false;
    } else if (level) {
      const marker = markerText(node);
      block = { list: { kind: /^\(?[\da-z]{1,5}[.)]/iu.test(marker) ? 'ordered' : 'bullet', depth: Math.min(boardRichTextLimits.listDepth, Number(level)), number: Number.parseInt(marker, 10) || 1 } };
      itemStarted = false;
    }
    const count = lines.length;
    for (const child of node.childNodes) visit(child, inlineStyle(node, name, style, origin), next);
    // Un paragraphe vide est une ligne vide ; un simple conteneur, rien.
    if (name === 'p' && lines.length === count) lines.push({ text: '', runs: [] });
    line = undefined;
    if (heading || name === 'li' || level) { block = before; itemStarted = name === 'li' ? started || Boolean(before.list) : started; }
  }
  visit(body, {}, { preserved: false, quote: false, lists: [], level: 0 });
  // Une partie du texte n’a pas été lue : mieux vaut le texte simple, entier.
  return tooDeep ? undefined : finish(lines, origin);
}

const listLine = /^([ \t]*)(?:([-*+•])|(\d{1,4})[.)])[ \t]+(.*)$/u;

/** « # installer » au-dessus d’une commande est un commentaire, pas un titre : seul un titre suivi d’une ligne vide, ou un autre signe, en décide. */
const onlyComments = (source: readonly string[], lines: readonly StyledLine[]) => {
  if (lines.some(line => line.list || line.runs.length || line.heading && line.heading > 1)) return false;
  const titles = source.flatMap((line, index) => headingOf(line) ? [index] : []);
  return titles.length > 0 && !titles.some(index => !source[index + 1]?.trim());
};

function headingOf(line: string) {
  const level = /^ {0,3}(#{1,6})[ \t]/u.exec(line);
  if (!level) return;
  let text = line.slice(level[0].length).trim();
  // « ## Titre ## » : les dièses de la fin ne font pas partie du titre.
  const end = addressEnd(text, new Set('#'));
  if (end < text.length && /\s/u.test(text[end - 1] ?? '')) text = text.slice(0, end).trimEnd();
  return text ? { level: level[1].length, text } : undefined;
}

export function readStyledMarkdown(raw: string, origin: string): StyledText | undefined {
  if (raw.includes('\t') && !/^\t+(?:[-*+]|\d+[.)]) /mu.test(raw)) return;
  const source = raw.replace(/^\uFEFF/u, '').split(/\r\n|[\r\n\u2028\u2029]/u);
  // Un tiret isolé ouvre souvent une réplique ou un nombre : il faut deux lignes pour une liste.
  const lists = source.filter(line => listLine.test(line)).length > 1;
  const lines: StyledLine[] = [];
  const fences = source.filter(line => /^\s*(?:```|~~~)/u.test(line)).length;
  let fenced = false;
  for (const written of source) {
    if (/^\s*(?:```|~~~)/u.test(written) && (fenced || fences > 1)) { fenced = !fenced; continue; }
    if (fenced) {
      lines.push({ text: written, indented: true, runs: written ? [{ start: 0, end: written.length, family: 'mono' }] : [] });
      continue;
    }
    const heading = headingOf(written);
    const quote = heading ? null : /^ {0,3}>[ \t]?(.*)$/u.exec(written);
    const item = lists && !heading && !quote ? listLine.exec(written) : null;
    const content = (heading?.text ?? quote?.[1] ?? item?.[4] ?? written).replace(/^\[([ xX])\][ \t]+/u, (found, mark: string) => item ? mark === ' ' ? '☐ ' : '☑ ' : found);
    const { value, runs } = parseBoardRichTextMarkdownLine(content, { links: true });
    const kept = runs.flatMap(({ link, ...run }) => {
      const safe = link && linkOf(link, origin);
      return safe ? [{ ...run, link: safe }] : Object.keys(run).length > 2 ? [run] : [];
    });
    lines.push({ text: value, runs: quote ? overlay(kept, 0, value.length, { italic: true }) : kept,
      ...(heading && { heading: Math.min(3, heading.level) as StyledLine['heading'] }),
      ...(item && { list: { kind: item[2] ? 'bullet' : 'ordered', depth: Math.min(boardRichTextLimits.listDepth, 1 + Math.floor(item[1].replace(/\t/gu, '  ').length / 2)), number: Number(item[3] ?? 1) } }) });
  }
  if (onlyComments(source, lines)) return;
  return finish(lines, origin);
}

const wordsOf = (text: string) => new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu));
const share = (words: ReadonlySet<string>, among: ReadonlySet<string>) => words.size ? [...words].filter(word => among.has(word)).length / words.size : 1;
/**
 * Le HTML n’est suivi que s’il dit la même chose que le texte simple : une page peut y mettre autre chose que ce que l’on a vu en copiant.
 * L’écart admis couvre les puces de Word, les numéros et les adresses écrites d’un seul côté.
 */
export const sameWords = (styled: StyledText, plain: string) => {
  const [shown, written] = [wordsOf(styled.text), wordsOf(plain)];
  return share(shown, written) >= .8 && share(written, shown) >= .5;
};

function readMatchingHtml(text: string, html: string, origin: string) {
  const styled = readStyledHtml(html, origin);
  return styled && sameWords(styled, withoutSecretLinks(text, origin)) ? styled : undefined;
}

/** Ce que le presse-papiers porte de mis en forme : le HTML d’abord, sinon le Markdown. */
export function readStyledPaste(text: string, html: string, origin: string) {
  if (!text.trim()) return;
  pasteSize(text);
  return readMatchingHtml(text, html, origin) ?? readStyledMarkdown(text, origin);
}

/** Dans un texte ouvert, l’éditeur lit déjà le gras, les liens et les listes du Markdown : restent les titres et les citations. */
export function readStyledEditorPaste(text: string, html: string, origin: string) {
  // Un texte n’en accepte pas plus : au-delà, le navigateur colle et coupe comme d’habitude.
  return text.trim() && text.length <= 2 * boardRichTextLimits.text ? readMatchingHtml(text, html, origin) ?? (/^ {0,3}(?:#{1,6}|>)[ \t]/mu.test(text) ? readStyledMarkdown(text, origin) : undefined) : undefined;
}

/** Vrai si ce HTML contient du texte, et pas seulement une image : ce texte passe alors avant l’aperçu qui l’accompagne. */
export function htmlHoldsText(html: string) {
  if (!html || html.length > styledHtmlLimit) return Boolean(html);
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  for (const element of body.querySelectorAll('style,script,template')) element.remove();
  return Boolean(body.textContent?.trim());
}

function validFormat(text: string, runs: BoardRichTextRun[], list: BoardRichTextListLine[]): BoardLabelTextFormat | undefined {
  if (!runs.length && !list.length) return;
  try {
    return normalizeEditableLabelFormat({ version: 1, label: { basis: text, ...(runs.length && { runs }), ...(list.length && { list }) } }, text, { lists: true, links: true }) ?? undefined;
  } catch { return; }
}

/** Vrai si la liste, recomptée depuis 1 par le tableau, garde les numéros du texte d’origine. */
function countsAlike(lines: readonly StyledLine[]) {
  const levels: { kind: string; number: number }[] = [];
  return lines.every(({ list }) => {
    if (!list) { levels.length = 0; return true; }
    if (list.continuation) return true;
    const depth = Math.min(list.depth, levels.length + 1);
    const current = levels[depth - 1];
    const number = current?.kind === list.kind ? current.number + 1 : 1;
    levels.length = depth;
    levels[depth - 1] = { kind: list.kind, number };
    // En Markdown, une liste peut porter « 1. » à chaque ligne.
    return list.kind !== 'ordered' || list.number === number || list.number === 1;
  });
}

function joined(lines: readonly StyledLine[]) {
  const runs: BoardRichTextRun[] = [];
  const list: BoardRichTextListLine[] = [];
  let offset = 0;
  for (const [index, line] of lines.entries()) {
    for (const { start, end, ...style } of line.runs) addRun(runs, start + offset, end + offset, style);
    const last = list.at(-1);
    const follows = lines[index - 1]?.list && last?.depth === line.list?.depth && last?.kind === line.list?.kind;
    if (line.list && (!line.list.continuation || follows)) {
      list.push({ start: offset, kind: line.list.kind, depth: line.list.depth as BoardRichTextListLine['depth'], ...(line.list.continuation && { continuation: true }) });
    }
    offset += line.text.length + 1;
  }
  const text = lines.map(line => line.text).join('\n');
  return { text, runs, list: repairBoardRichTextList(text, list) };
}

/** Écrit la puce ou le numéro dans le texte, là où une vraie liste n’est pas possible. */
function marked(line: StyledLine): StyledLine {
  if (!line.list) return line;
  const { kind, depth, number, continuation } = line.list;
  const prefix = '    '.repeat(depth - 1) + (continuation ? '  ' : kind === 'ordered' ? `${number}. ` : '• ');
  return { text: prefix + line.text, runs: shifted(line.runs, prefix.length, prefix.length + line.text.length) };
}

export type StyledPiece = { text: string; format?: BoardLabelTextFormat; fontSize?: number; lost?: true };

/** Lignes réunies dans un seul texte. `lost` : la mise en forme dépasse ce qu’un texte peut garder, seuls les mots restent. */
export function styledPiece(lines: readonly StyledLine[], support?: StyledSupport): StyledPiece {
  const kept = support?.links ? lines : lines.map(line => ({ ...line, runs: line.runs.flatMap(({ link: _link, ...run }) => Object.keys(run).length > 2 ? [run] : []) }));
  const real = support?.lists && countsAlike(kept) && joined(kept);
  if (real) {
    if (!real.runs.length && !real.list.length) return { text: real.text };
    const format = validFormat(real.text, real.runs, real.list);
    if (format) return { text: real.text, format };
  }
  const { text, runs } = joined(kept.map(marked));
  const format = support && validFormat(text, runs, []);
  return { text, ...(format ? { format } : runs.length && { lost: true as const }) };
}

/** Plus grands que le corps d’un texte collé, comme les titres du panneau. */
const headingSizes = { 1: 64, 2: 57, 3: 51 } as const;

/** Une ligne posée seule. Un titre y prend sa taille ; dans une liste numérotée, le numéro reste écrit : il repartirait sinon à 1. */
export function styledParagraph(line: StyledLine, support?: StyledSupport): StyledPiece {
  const alone = line.list && !line.list.continuation && line.list.kind === 'bullet' ? { ...line, list: { ...line.list, depth: 1 } } : line.list ? { ...marked({ ...line, list: { ...line.list, depth: 1 } }) } : line;
  return { ...styledPiece([trimmed(alone)], support), ...(line.heading && support && { fontSize: headingSizes[line.heading] }) };
}

/** Un post-it ne porte que la phrase, sans puce ni numéro. */
export const styledNote = ({ list: _list, ...line }: StyledLine, support?: StyledSupport) => styledPiece([trimmed(line)], support);

function trimmed(line: StyledLine): StyledLine {
  const text = line.text.trim();
  return text === line.text ? line : { ...line, text, runs: shifted(line.runs, line.text.trimStart().length - line.text.length, text.length) };
}
