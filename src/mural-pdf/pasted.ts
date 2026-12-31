import { serializeDelimited } from './pasted-rows.ts';

/**
 * Ce que Mural met dans le presse-papiers n’est décrit nulle part. Seuls les formats communs sont lus : le texte, un bloc par post-it.
 * Le HTML n’est jamais construit ni affiché : `DOMParser` le lit dans un document inerte, qui ne charge rien et n’exécute rien.
 */
export const pastedLimit = 2 * 1024 * 1024;

/** `null` : trop long pour être lu en entier. */
export function pastedFile(data: Pick<DataTransfer, 'getData'>, name: string): File | null | undefined {
  const plain = data.getData('text/plain'), html = data.getData('text/html');
  if (plain.length > pastedLimit || !plain.trim() && html.length > pastedLimit) return null;
  const blocks = plain.trim() && !isData(plain) ? paragraphs(plain) : html ? fromHtml(html) : [];
  return blocks.length ? new File([serializeDelimited(['text', ...blocks])], `${name}.csv`, { type: 'text/csv' }) : undefined;
}

/** Des lignes vides séparent les textes ; sans elles, chaque ligne en est un. */
export function paragraphs(text: string) {
  const lines = text.replace(/\r\n?/gu, '\n');
  return lines.split(/\n[^\S\n]*\n+/u.test(lines) ? /\n[^\S\n]*\n+/u : /\n/u).map(part => part.trim()).filter(Boolean);
}

/** Des données d’un logiciel, et non un texte qui commence par un crochet. */
function isData(text: string) {
  if (!/^\s*[[{]/u.test(text)) return false;
  try { return typeof JSON.parse(text) === 'object'; } catch { return false; }
}

const blockTags = new Set(['P', 'DIV', 'LI', 'TD', 'TH', 'TR', 'UL', 'OL', 'TABLE', 'BR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'PRE', 'HR']);
const silentTags = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);
/** Tous les mots, dans l’ordre, coupés aux blocs. Une pile, et non un appel par niveau : l’imbrication peut être démesurée. */
function fromHtml(html: string) {
  const { body } = new DOMParser().parseFromString(html, 'text/html'), texts: string[] = [];
  let text = '';
  const cut = () => { const words = text.replace(/\s+/gu, ' ').trim(); if (words) texts.push(words); text = ''; };
  const walk: (Node | null)[] = [body];
  while (walk.length) {
    const node = walk.pop();
    if (!node) { cut(); continue; }
    if (node.nodeType === Node.TEXT_NODE) { text += node.nodeValue ?? ''; continue; }
    if (silentTags.has(node.nodeName)) continue;
    if (blockTags.has(node.nodeName)) { cut(); walk.push(null); }
    for (let child = node.lastChild; child; child = child.previousSibling) walk.push(child);
  }
  cut();
  return texts;
}
