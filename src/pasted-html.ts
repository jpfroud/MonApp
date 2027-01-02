import { styledHtmlLimit } from './styled-paste.ts';

const rows = new Set(['P', 'DIV', 'LI', 'TR', 'UL', 'OL', 'DL', 'DT', 'DD', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'PRE', 'HR']);
const silent = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'TITLE']);

/**
 * Quelques logiciels ne donnent que du HTML : ses mots, une ligne par bloc, une tabulation entre deux cellules. Rien n’est affiché, chargé
 * ni exécuté : `DOMParser` lit un document inerte. Une pile, et non un appel par niveau : l’imbrication peut être démesurée.
 */
export function textOfHtml(html: string) {
  if (!html || html.length > styledHtmlLimit) return '';
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const lines: string[] = [];
  let line = '', cells = 0;
  const end = () => { if (line.trim()) lines.push(line.replace(/ +$/u, '')); line = ''; };
  const walk: (Node | (() => void))[] = [body];
  while (walk.length) {
    const node = walk.pop()!;
    if (typeof node === 'function') { node(); continue; }
    if (node.nodeType === Node.TEXT_NODE) {
      const words = (node.nodeValue ?? '').replace(/[ \t\r\n\f]+/gu, ' ');
      line += !line || /[ \t]$/u.test(line) ? words.trimStart() : words;
      continue;
    }
    if (!(node instanceof Element) || silent.has(node.nodeName)) continue;
    const cell = node.nodeName === 'TD' || node.nodeName === 'TH';
    // Un paragraphe dans une cellule ne coupe pas la ligne du tableau.
    const apart = !cells && (rows.has(node.nodeName) || node.nodeName === 'BR');
    if (apart) { end(); walk.push(end); }
    else if (cells && (rows.has(node.nodeName) || node.nodeName === 'BR') && line && !/[ \t]$/u.test(line)) line += ' ';
    if (cell) {
      if (!cells && node.previousElementSibling) line = `${line.replace(/ +$/u, '')}\t`;
      cells += 1;
      walk.push(() => { cells -= 1; });
    }
    for (let child = node.lastChild; child; child = child.previousSibling) walk.push(child);
  }
  end();
  return lines.join('\n');
}
