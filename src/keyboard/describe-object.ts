import { locale, plural, t } from '../i18n/text.ts';
import { isAiObject } from '../../server/ai/object-mark.mjs';
import { decodeBoardChart } from '../../server/board-chart.mjs';
import { boardDocumentText, decodeBoardDocument } from '../../server/board-document.mjs';
import { objectBodyFill } from '../canvas-object-style';
import { colorGrid } from '../color-grid';
import type { BoardObject } from '../model';
import { countKinds, objectKind, objectKindLabels } from '../object-kinds';
import { parseTableText } from '../table';

const channels = (value: string) => {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/iu.exec(value.trim());
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?!00$)/iu.exec(short ? `#${short.slice(1).map(part => part + part).join('')}` : value.trim());
  return match && match.slice(1, 4).map(part => parseInt(part, 16));
};

/** Nom de la couleur la plus proche dans la palette : une couleur personnelle se dit aussi avec un mot. Une couleur transparente n’en a pas. */
export function spokenColor(value: string | undefined) {
  const color = value && channels(value);
  if (!color) return undefined;
  let nearest: { label: string; gap: number } | undefined;
  for (const { value: known, label } of colorGrid) {
    const [red, green, blue] = channels(known)!.map((channel, index) => channel - color[index]);
    // Écart pondéré : l’œil distingue mieux les verts que les bleus.
    const gap = 2 * red * red + 4 * green * green + 3 * blue * blue;
    if (!nearest || gap < nearest.gap) nearest = { label, gap };
  }
  return nearest?.label.toLocaleLowerCase(locale);
}

/** Couleur qu’on voit, y compris celle d’origine ; le contour, pour une forme sans fond. */
function saidColor(object: BoardObject) {
  const kind = objectKind(object);
  const said = (value: string | undefined) => { const name = spokenColor(value); return name && t('couleur {name}', { name }); };
  const outlined = (value: string | undefined) => { const name = spokenColor(value); return name && t('contour {name}', { name }); };
  if (kind === 'connector' || kind === 'pen') return said(object.stroke ?? object.color ?? lineInk);
  // L’encre d’origine d’un texte s’adapte au fond du tableau : seule une couleur choisie se dit.
  if (kind === 'text') return said(object.textColor ?? object.color);
  if (['sticky', 'shape', 'mindMap', 'card', 'frame'].includes(kind)) return said(objectBodyFill(object)) ?? outlined(object.stroke ?? object.color);
  return undefined;
}

const lineInk = '#8065e9';
const list = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
const canHoldText = new Set(['sticky', 'text', 'shape', 'mindMap', 'card']);
/** Ce qui manque, dit avec le bon mot ; rien pour un dessin, qui n’a pas de texte. */
const missingText = (object: BoardObject) => canHoldText.has(objectKind(object)) ? t('Sans texte')
  : object.type === 'image' ? t('Sans description') : object.type === 'document' || object.type === 'chart' || object.type === 'frame' ? t('Sans titre') : '';
function tableRows(object: BoardObject) {
  try { return object.type === 'table' ? parseTableText(object.text) : undefined; } catch { return undefined; }
}

/** « Post-it (2) et Textes (1) ». */
export const listKinds = (objects: readonly BoardObject[]) =>
  list.format([...countKinds(objects)].map(([kind, count]) => `${objectKindLabels[kind]} (${count})`));

const contentsOf = (objects: readonly BoardObject[]) => objects.length
  ? plural(objects.length, 'Contient {count} objet : {kinds}', 'Contient {count} objets : {kinds}', { count: objects.length, kinds: listKinds(objects) }) : t('Vide');

/** « Relie Accueil à Paiement » : un connecteur ne dit rien sans ce qu’il relie. */
function linked({ from, to }: { from?: string; to?: string }) {
  const short = (name: string) => { const line = name.replace(/\s+/gu, ' ').trim(); return line.length > 60 ? `${line.slice(0, 60).trimEnd()}…` : line; };
  return from && to ? t('Relie « {from} » à « {to} »', { from: short(from), to: short(to) }) : from ? t('Part de « {from} », sans arrivée', { from: short(from) })
    : to ? t('Arrive à « {to} », sans départ', { to: short(to) }) : t('Sans objet relié');
}

/**
 * Ce qu’un lecteur d’écran dit d’un objet : type, couleur, texte, position ; pour une zone, son titre et son contenu.
 * `label` est son texte affiché, absent quand il n’en a pas.
 */
export function describeObject(object: BoardObject, { type, label, contents, ends, rank, outside }: {
  type: string;
  label?: string;
  /** Objets de la zone, si c’en est une. */
  contents?: readonly BoardObject[];
  /** Ce que relie un connecteur : le nom de chaque bout, absent s’il est libre. */
  ends?: { from?: string; to?: string };
  /** Place dans le parcours en cours. */
  rank?: { at: number; of: number };
  /** Sorti du canevas borné. */
  outside?: boolean;
}) {
  const color = saidColor(object);
  const rows = tableRows(object);
  const text = label?.replace(/\s+/gu, ' ').trim();
  return [
    color ? `${type}, ${color}` : type,
    text ? text.length > 120 ? `${text.slice(0, 120).trimEnd()}…` : text : missingText(object),
    object.mindMapBranchLabel ? t('Étiquette de sa liaison : {text}', { text: object.mindMapBranchLabel.text }) : '',
    rows ? [plural(rows.length, '{count} ligne', '{count} lignes', { count: rows.length }), plural(rows[0]?.length ?? 0, '{count} colonne', '{count} colonnes', { count: rows[0]?.length ?? 0 })].join(', ') : '',
    contents ? contentsOf(contents) : '',
    ends ? linked(ends) : '',
    t('Position {x}, {y}', { x: Math.round(object.x), y: Math.round(object.y) }),
    outside ? t('Hors du canevas') : '',
    isAiObject(object.id) ? t('Créé avec l’IA') : '',
    object.locked ? t('Verrouillé') : '',
    rank ? t('{at} sur {of}', rank) : '',
  ].filter(Boolean).map(part => /[.!?…;:]$/u.test(part) ? part : `${part}.`).join(' ');
}

/** Un nombre comme on l’écrit dans cette langue, sans séparateur de milliers : un lecteur d’écran le lit d’un trait. */
const written = new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 20 });
const between = t(' ; ');
const inOneLine = (text?: string) => text?.trim().replace(/\s*\n\s*/gu, between).replace(/\s+/gu, ' ');
function writtenInside(object: BoardObject) {
  const document = object.type === 'document' && decodeBoardDocument(object.text);
  if (document) return boardDocumentText(document);
  const chart = object.type === 'chart' && decodeBoardChart(object.text);
  return chart ? [chart.title, chart.series, ...chart.rows.map(({ label, value }) => t('{label} : {value}', { label, value: `${written.format(value)} ${chart.unit}`.trim() }))]
    .filter(Boolean).join('\n') : undefined;
}

/** Texte entier d’un objet, sans sa description ; un tableau, un document ou un graphique se lit ligne par ligne. */
export function readWhole(object: BoardObject, type: string, label?: string) {
  const cells = tableRows(object)?.map(row => row.map(cell => cell.replace(/\s+/gu, ' ').trim() || t('vide')).join(', ')).join(between);
  const text = cells ?? inOneLine(writtenInside(object)) ?? label?.replace(/\s+/gu, ' ').trim();
  return `${type}. ${text || `${missingText(object) || t('Sans texte')}.`}`;
}

/** Plusieurs objets choisis ensemble. */
export const describeSelection = (objects: readonly BoardObject[]) => t('{count} objets sélectionnés : {kinds}.', { count: objects.length, kinds: listKinds(objects) });
