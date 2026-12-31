import type { BoardObject } from '../model';
import { readDelimitedRows } from '../table.ts';

/**
 * Le CSV de Mural ne contient que des post-it, et sa documentation publique ne décrit pas ses colonnes. Elles se devinent à leur titre,
 * sinon à leur contenu. Module pur ; le fichier n’est que du texte.
 */
export const notesCsvLimits = Object.freeze({ bytes: 5 * 1024 * 1024, notes: 5000, text: 8192, columns: 200 });
const side = 160, gap = 24;
const titles = { text: /^(?:text|texte|content|contenu|sticky(?: note)?(?: text)?|note|body|message)$/iu, color: /colou?r|couleur/iu, x: /^(?:x|(?:position|pos)[ _-]?x|left)$/iu, y: /^(?:y|(?:position|pos)[ _-]?y|top)$/iu };
const hex = /^#[\da-f]{6}(?:ff)?$/iu;

export function notesFromCsv(input: string, id: () => string): { objects: BoardObject[]; left: number; /** Textes trop longs, coupés. */ cut: number; placed: boolean } | undefined {
  const contents = input.replace(/^\uFEFF/u, '');
  const rows = [',', ';', '\t'].flatMap(delimiter => { const read = readDelimitedRows(contents, delimiter); return read ? [read] : []; })
    .sort((a, b) => (b[0]?.length ?? 0) - (a[0]?.length ?? 0))[0]?.filter(row => row.some(cell => cell.trim()));
  if (!rows?.length) return;
  if (rows[0].length > notesCsvLimits.columns) return;
  let cut = 0;
  const heading = rows[0].map(cell => cell.trim());
  const find = (title: RegExp) => heading.findIndex(cell => title.test(cell));
  let text = find(titles.text);
  const headed = text >= 0 || find(titles.color) >= 0 || find(titles.x) >= 0;
  const body = headed ? rows.slice(1) : rows;
  if (text < 0) {
    // Sans titre connu, la colonne de mots la plus longue : ni nombres, ni dates, ni adresses.
    const weights = heading.map((_, column) => body.slice(0, 200).reduce((sum, row) => sum + (/\p{L}{2}/u.test(row[column] ?? '') && !/^(?:https?:|\S+@)/u.test(row[column] ?? '') ? (row[column] ?? '').length : 0), 0));
    text = weights.indexOf(Math.max(...weights));
    if (!(weights[text] > 0)) return;
  }
  const [color, x, y] = [titles.color, titles.x, titles.y].map(find);
  const number = (value: string | undefined) => value?.trim() ? Number(value.replace(',', '.')) : Number.NaN;
  const notes = body.flatMap(row => {
    const entire = (row[text] ?? '').replace(/\r\n?/gu, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\ufffd\p{Cs}]/gu, '').trim(), written = entire.slice(0, notesCsvLimits.text).replace(/\p{Cs}$/u, '');
    if (written.length < entire.length) cut += 1;
    const paint = color < 0 ? '' : (row[color] ?? '').trim();
    return written ? [{ text: written, fill: hex.test(paint) ? paint.slice(0, 7).toLowerCase() : undefined, x: x < 0 ? Number.NaN : number(row[x]), y: y < 0 ? Number.NaN : number(row[y]) }] : [];
  });
  if (!notes.length) return;
  const kept = notes.slice(0, notesCsvLimits.notes), columns = Math.ceil(Math.sqrt(kept.length));
  const placed = kept.every(note => Math.abs(note.x) <= 1e7 && Math.abs(note.y) <= 1e7) && new Set(kept.map(note => `${note.x} ${note.y}`)).size > kept.length / 2;
  return { left: notes.length - kept.length, cut, placed, objects: kept.map(({ text, fill, x, y }, index) => ({ id: id(), type: 'sticky', shape: 'rectangle', text, fill: fill ?? '#fff1a5', w: side, h: side, layer: index,
    x: placed ? x : (index % columns) * (side + gap), y: placed ? y : Math.floor(index / columns) * (side + gap) })) };
}
