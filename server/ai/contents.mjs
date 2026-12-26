import { jsonLine } from './prompts.mjs';
import { estimatedTokens, plainText, squeezed } from './text.mjs';

// Les objets du tableau tels que le modèle les reçoit, et les renvois qu’il y fait.

const kinds = { sticky: 'post-it', text: 'texte', card: 'carte', frame: 'zone', table: 'tableau', code: 'code', document: 'document', connector: 'liaison', line: 'liaison', arrow: 'liaison' };

export const line = (item, index, cap) => jsonLine({ n: index + 1, type: kinds[item.type] ?? 'forme', texte: item.text.length > cap ? `${item.text.slice(0, cap).toWellFormed()}…` : item.text,
  ...(item.votes && { voix: item.votes }) });

/** Raccourcit les textes les plus longs jusqu’à ce que tout tienne : un objet n’est jamais retiré en silence. */
export function fittedContents(items, room, caps = [4000, 2000, 1000, 500, 250, 120, 60]) {
  for (const cap of caps) {
    const lines = items.map((item, index) => line(item, index, cap));
    if (estimatedTokens(lines.join('\n')) <= room) return { lines, shortened: items.filter(({ text }) => text.length > cap).length };
  }
  return undefined;
}

export const numbers = (values, count) => [...new Set((Array.isArray(values) ? values : [values]).map(Number))].filter(n => Number.isInteger(n) && n >= 1 && n <= count);

/** Un paragraphe puis des points ; chaque passage peut renvoyer aux objets dont il vient. */
export function readPassages(text, items) {
  const passages = [];
  for (const raw of squeezed(text).split('\n')) {
    const sources = [...raw.matchAll(/\[((?:n\s*[°=:]?\s*)?\d{1,5}(?:\s*[,;]\s*(?:n\s*[°=:]?\s*)?\d{1,5})*)\]/giu)].flatMap(([, list]) => list.match(/\d+/gu));
    const point = /^\s*(?:[-•*]|\d{1,2}[.)])\s+/u.test(raw);
    const content = plainText(raw.replace(/\s*\[(?:n\s*[°=:]?\s*)?\d{1,5}(?:\s*[,;]\s*(?:n\s*[°=:]?\s*)?\d{1,5})*\]/giu, '').replace(/^\s*(?:[-•*]|\d{1,2}[.)]|#{1,4})\s+/u, ''), 800);
    if (!content || passages.length >= 20) continue;
    passages.push({ kind: point ? 'point' : 'paragraph', text: content, sources: numbers(sources, items.length).map(n => items[n - 1].id) });
  }
  return passages;
}
