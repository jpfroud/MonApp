import { serializeDelimited } from './pasted-rows.ts';

/**
 * Ce que Mural met dans le presse-papiers n’est décrit nulle part. Seuls les formats communs sont lus : le texte, un bloc par post-it.
 * Le HTML n’est jamais construit ni affiché : `DOMParser` le lit dans un document inerte, qui ne charge rien et n’exécute rien.
 */
export const pastedLimit = 2 * 1024 * 1024;

export function pastedFile(data: Pick<DataTransfer, 'getData'>, name: string): File | undefined {
  const plain = data.getData('text/plain').slice(0, pastedLimit), html = data.getData('text/html');
  const blocks = plain.trim() && !/^\s*[[{]/u.test(plain) ? paragraphs(plain) : html && html.length <= pastedLimit ? fromHtml(html) : [];
  return blocks.length ? new File([serializeDelimited(['text', ...blocks])], `${name}.csv`, { type: 'text/csv' }) : undefined;
}

/** Des lignes vides séparent les textes ; sans elles, chaque ligne en est un. */
export function paragraphs(text: string) {
  const lines = text.replace(/\r\n?/gu, '\n');
  return lines.split(/\n[^\S\n]*\n+/u.test(lines) ? /\n[^\S\n]*\n+/u : /\n/u).map(part => part.trim()).filter(Boolean);
}

function fromHtml(html: string) {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  for (const element of body.querySelectorAll('script, style, template, noscript')) element.remove();
  const blocks = [...body.querySelectorAll('p, li, td, div, span')].filter(element => !element.querySelector('p, li, td, div'));
  const words = (element: Element) => (element.textContent ?? '').replace(/\s+/gu, ' ').trim();
  const nested = new Set(blocks);
  const texts = blocks.filter(element => !element.parentElement || !nested.has(element.parentElement)).map(words).filter(Boolean);
  return texts.length ? texts : [words(body)].filter(Boolean);
}
