import { formerClipboard } from '../server/former-name.mjs';
import { boardTagList, type BoardTag } from '../server/board-tag-rules.mjs';
import { clipboardCodeLimit, clipboardSelection, readableSelectionText, selectionRows } from './clipboard.ts';
import { localImageType } from './image-formats.ts';
import type { BoardObject } from './model';
import { plural, t } from './i18n/text.ts';

/**
 * Ce que Canevif met dans le presse-papiers. Un autre logiciel y lit du texte ou un tableau ; Canevif y retrouve ses objets,
 * dans un format à lui et, pour un autre navigateur, dans un attribut du HTML qui ne s’affiche nulle part.
 */
const tagsFormat = 'application/x-canevif-tags';
const codeAttribute = 'data-canevif-selection';
const tagsAttribute = 'data-canevif-tags';

// Un navigateur récrit ce HTML à sa façon : une espace insécable y devient « &nbsp; ».
const entities: Record<string, string> = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;', '\u00a0': '&#160;' };
const escapeHtml = (text: string) => text.replace(/[&"<>\u00a0]/gu, character => entities[character]);
const unescapeHtml = (text: string) => text.replace(/&(quot|lt|gt|amp|nbsp|#160|#xa0|#10|#xa|#34|#39);/giu,
  (_, name: string) => ({ quot: '"', lt: '<', gt: '>', amp: '&', nbsp: '\u00a0', '#160': '\u00a0', '#xa0': '\u00a0', '#10': '\n', '#xa': '\n', '#34': '"', '#39': "'" })[name.toLowerCase()]!);

function attribute(html: string, name: string) {
  // Lu comme du texte : construire la page du presse-papiers pourrait charger ce qu’elle contient.
  const start = html.indexOf(name + '="');
  if (start < 0) return '';
  const from = start + name.length + 2;
  const end = html.indexOf('"', from);
  return end < 0 ? '' : unescapeHtml(html.slice(from, end));
}

function readableHtml(objects: readonly BoardObject[]) {
  return selectionRows(objects).map(({ rows, table }) => table
    ? `<table>${rows.map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</table>`
    : rows.map(([line]) => `<p>${escapeHtml(line)}</p>`).join('')).join('');
}

/** Remplace le code des objets, déjà écrit par `writeClipboardScene`, par un texte lisible, et le range là où il ne se voit pas. */
export function dressClipboard(data: DataTransfer, encoded: string, objects: readonly BoardObject[], tags: readonly BoardTag[]) {
  const colors = tags.length ? JSON.stringify(tags) : '';
  const html = `<meta charset="utf-8"><span ${codeAttribute}="${escapeHtml(encoded).replace(/\n/gu, '&#10;')}"${colors && ` ${tagsAttribute}="${escapeHtml(colors)}"`}></span>`
    + readableHtml(objects);
  data.setData('text/plain', readableSelectionText(objects)
    || (plural(objects.length, 'Sélection Canevif : 1 objet', 'Sélection Canevif : {count} objets', { count: objects.length })));
  data.setData('text/html', html);
  if (colors) data.setData(tagsFormat, colors);
}

export const noClipboardImage = t('Le presse-papiers ne contient pas d’image.');
export const clipboardImages = (data: DataTransfer) => Array.from(data.files).filter(file => file.type.startsWith('image/') || localImageType(file));

/** Les objets Canevif du presse-papiers, encore codés ; à défaut, le texte, où les versions précédentes mettaient ce code. */
export function clipboardCode(data: DataTransfer) {
  return clipboardSelection(data) || attribute(data.getData('text/html'), codeAttribute) || data.getData('text/plain');
}

/** Étiquettes et couleurs copiées avec les post-it ; vide si rien de valide n’est joint. */
export function clipboardTags(data: DataTransfer): BoardTag[] {
  const raw = data.getData(tagsFormat) || data.getData(formerClipboard.tags) || attribute(data.getData('text/html'), tagsAttribute);
  if (!raw || raw.length > 64 * 1024) return [];
  try { return boardTagList(JSON.parse(raw)) ?? []; }
  catch { return []; }
}

/** Copie par un bouton : le navigateur n’y accepte que du texte et du HTML. Sans HTML, le code reste dans le texte, comme avant. */
export async function writeSystemClipboard(data: DataTransfer) {
  const html = data.getData('text/html');
  if (html && typeof ClipboardItem === 'function' && typeof navigator.clipboard.write === 'function') {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([data.getData('text/plain')], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]);
      return;
    } catch { /* L’écriture simple peut rester permise. */ }
  }
  await navigator.clipboard.writeText(clipboardCode(data));
}

/** Le HTML d’une copie Canevif contient ses images : il dépasse la limite d’un simple indice de format. */
export async function readClipboardHtml(html: Blob, hintLimit: number) {
  if (html.size <= hintLimit) return html.text();
  if (html.size > 2 * clipboardCodeLimit) return '';
  const text = await html.text();
  return text.includes(codeAttribute + '="') ? text : '';
}
