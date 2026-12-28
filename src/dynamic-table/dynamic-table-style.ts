import type { Point } from '../model';
import { readTableExtras, tableExtrasLimit, type TableExtras } from '../../server/table-extras.mjs';

// Réglages d’un tableau dynamique, rangés dans `points` (voir table-style.ts) à des adresses qu’une version plus ancienne ignore :
// elle montre alors un tableau ordinaire. Toujours x = adresse × 256 + 1.
// 9500 : y = 1, plus 2 si la question de départ attend sa réponse, plus 4 si la vue « Colonnes » a été ajoutée.
// 9501 : y = rang de la colonne qui regroupe la vue « Colonnes », compté depuis 1.
// 9510 + colonne : y = type de la colonne, plus 16 × liste de choix proposée.
// 9600 et plus : nom du tableau, trois octets UTF-8 par point.
// 40000 et plus : types nouveaux, choix réglés et vues, voir server/table-extras.mjs. Un type nouveau y est seul écrit : une page 1.0.5 lit du texte.

/** Types enregistrés par leur rang : ne pas changer l’ordre. */
const rankedKinds = ['text', 'choice', 'check', 'date', 'person'] as const;
const addedKinds = ['number', 'paragraph', 'multi', 'url'] as const;
export const columnKinds = ['text', 'paragraph', 'number', 'choice', 'multi', 'check', 'date', 'person', 'url'] as const;
export type ColumnKind = typeof columnKinds[number];
/** `color` : #rrggbb, ou vide. */
export interface ColumnOption { name: string; color: string }
export interface DynamicColumn { kind: ColumnKind; /** Rang d’une liste de `choiceLists`. */ list?: number; /** Choix réglés, dans leur ordre ; ils remplacent la liste proposée. */ options?: readonly ColumnOption[] }
export const filterTests = ['is', 'not', 'has', 'empty', 'filled', 'above', 'below'] as const;
export interface ViewFilter { column: number; test: typeof filterTests[number]; value: string }
/** Une vue ajoutée au tableau. « Tableau » (`gridView`) n’en est pas une : elle montre tout et porte seulement un nom et une place. */
export interface TableView {
  id: string;
  type: 'table' | 'lanes';
  name: string;
  group?: number;
  sort?: { column: number; direction: 1 | -1 };
  filters: readonly ViewFilter[];
  hidden: readonly number[];
}
/** Les deux vues d’une page 1.0.5. */
export const gridView = 'table', firstLanes = 'lanes';
export const tableViewLimit = 12, viewNameLimit = 40, optionLimit = 40, optionNameLimit = 60;
export interface DynamicStyle {
  name: string;
  /** La question de départ attend sa réponse. */
  asking?: true;
  /** La vue « Colonnes » a été ajoutée, pour tout le monde. */
  lanes?: true;
  /** Colonne qui la regroupe. */
  group?: number;
  /** Absent pour une colonne de texte. */
  columns: readonly (DynamicColumn | undefined)[];
  /** Vues dans leur ordre ; absent tant que personne n’en a réglé. */
  views?: readonly TableView[];
  /** Une version plus récente a réglé ce tableau : ses choix et ses vues ne se changent pas ici. */
  newer?: true;
}

/**
 * Titre et choix proposés d’office ; ceux déjà écrits dans la colonne s’y ajoutent. L’ordre est enregistré : ajouter seulement à la fin.
 * Ces mots s’écrivent dans le tableau, que chacun lit dans sa langue : toutes sont ici, pour reconnaître celle du tableau.
 */
export const choiceLists = [undefined,
  { fr: ['État', 'À faire', 'En cours', 'Fait'], en: ['Status', 'To do', 'In progress', 'Done'] }, // hors traduction : mots du tableau
  { fr: ['État', 'À décider', 'Décidé', 'Reporté'], en: ['Status', 'To decide', 'Decided', 'Postponed'] }, // hors traduction : mots du tableau
  { fr: ['Suite', 'À creuser', 'Retenue', 'Écartée'], en: ['Next step', 'To explore', 'Kept', 'Dropped'] }, // hors traduction : mots du tableau
] as const;
/** Case vide, peinte sans être enregistrée. */
export const uncheckedMark = '☐';
export const tableNameLimit = 60;

const markerAddress = 9500, groupAddress = 9501, columnAddress = 9510, columnEnd = 9536, nameAddress = 9600, nameEnd = 9700;
const at = (address: number, y: number): Point => ({ x: address * 256 + 1, y });

export function readDynamicStyle(points: readonly Point[]): DynamicStyle | undefined {
  let marker = 0, group: number | undefined;
  const columns: (DynamicColumn | undefined)[] = [], name: number[] = [];
  for (const { x, y } of points) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || y < 1 || y > 0xffffff || x % 256 !== 1) continue;
    const address = (x - 1) / 256;
    if (address === markerAddress) marker = y;
    else if (address === groupAddress) group = y - 1;
    else if (address >= columnAddress && address < columnEnd) {
      const kind = rankedKinds[y % 16], list = Math.floor(y / 16);
      if (kind && kind !== 'text') columns[address - columnAddress] = { kind, ...(list > 0 && list < choiceLists.length && { list }) };
    } else if (address >= nameAddress && address < nameEnd) name[address - nameAddress] = y;
  }
  if (!(marker & 1)) return;
  const bytes = Array.from(name, part => part ? [part >> 16, part >> 8 & 255, part & 255] : []).flat().filter(Boolean);
  const { extras, newer } = readTableExtras(points);
  extras?.c.slice(0, columnEnd - columnAddress).forEach((extra, index) => {
    const added = addedKinds.find(kind => kind === extra?.k), kind = columns[index]?.kind ?? added;
    // Un type donné depuis par une page 1.0.5 l’emporte.
    if (!kind) return;
    const options = kind === 'choice' || kind === 'multi' ? readOptions(extra?.o) : undefined;
    columns[index] = { ...columns[index], kind, ...(options && { options }) };
  });
  const views = extras && readViews(extras.v, Boolean(marker & 4), group);
  return { name: new TextDecoder().decode(new Uint8Array(bytes)), columns, ...(views?.length && { views }), ...(newer && { newer: true as const }),
    ...(marker & 2 && { asking: true as const }), ...(marker & 4 && { lanes: true as const }), ...(group !== undefined && { group }) };
}

const words = (value: unknown, limit: number) => typeof value === 'string' ? Array.from(value.replace(/[\p{Cc}\s]+/gu, ' ').trim()).slice(0, limit).join('').trim() : '';
export const optionName = (value: unknown) => words(value, optionNameLimit).normalize('NFC');
export const viewName = (value: unknown) => words(value, viewNameLimit);

function readOptions(found: unknown): ColumnOption[] | undefined {
  if (!Array.isArray(found)) return;
  const options = new Map<string, ColumnOption>();
  for (const entry of found.slice(0, optionLimit)) {
    const name = optionName(entry?.[0]);
    if (name && !options.has(name)) options.set(name, { name, color: typeof entry[1] === 'string' && /^#[0-9a-f]{6}$/iu.test(entry[1]) ? entry[1] : '' });
  }
  return [...options.values()];
}

function readViews(found: readonly unknown[], lanes: boolean, group: number | undefined): TableView[] {
  const rank = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) < columnEnd - columnAddress;
  const views = new Map<string, TableView>();
  for (const entry of found.slice(0, tableViewLimit) as any[]) {
    const id = typeof entry?.i === 'string' ? entry.i.slice(0, 16) : '';
    // Une page 1.0.5 a pu retirer sa vue « Colonnes ».
    if (!id || views.has(id) || id === firstLanes && !lanes) continue;
    const own = id === firstLanes ? group : entry.g;
    views.set(id, { id, type: id === gridView || id !== firstLanes && entry.t !== 'l' ? 'table' : 'lanes', name: viewName(entry.n), ...(rank(own) && { group: own }),
      ...(rank(entry.s?.[0]) && { sort: { column: entry.s[0], direction: entry.s[1] === -1 ? -1 as const : 1 as const } }),
      filters: (Array.isArray(entry.f) ? entry.f.slice(0, 10) : []).flatMap((filter: any) => {
        const test = filterTests.find(known => known === filter?.[1]);
        return test && rank(filter[0]) ? [{ column: filter[0], test, value: typeof filter[2] === 'string' ? filter[2].slice(0, 200) : '' }] : [];
      }), hidden: Array.isArray(entry.h) ? [...new Set<number>(entry.h.filter(rank))] : [] });
  }
  return [...views.values()];
}

export function extrasOf({ columns, views }: DynamicStyle): TableExtras {
  return { c: Array.from(columns, column => {
    const added = addedKinds.some(kind => kind === column?.kind);
    return column && (added || column.options) ? { ...(added && { k: column.kind }), ...(column.options && { o: column.options.map(({ name, color }): [string, string?] => color ? [name, color] : [name]) }) } : null;
  }), v: (views ?? []).map(({ id, type, name, group, sort, filters, hidden }) => ({ i: id, t: type === 'lanes' ? 'l' as const : 't' as const, ...(name && { n: name }), ...(group !== undefined && { g: group }),
    ...(sort && { s: [sort.column, sort.direction] as [number, 1 | -1] }), ...(filters.length && { f: filters.map(({ column, test, value }): [number, string, string?] => value ? [column, test, value] : [column, test]) }), ...(hidden.length && { h: [...hidden] }) })) };
}

/**
 * Place que ces réglages peuvent prendre un jour. Un mot mis en forme compte avec ses rangs et ses positions au plus long :
 * taper, trier ou insérer une ligne les décale sans que la place manque jamais, et rien ne se perd en route.
 */
const roomOf = (extras: TableExtras) => new TextEncoder().encode(JSON.stringify({ c: extras.c ?? [], v: extras.v ?? [],
  w: extras.w?.map(([, , , runs]) => [100, 10, 'aaaaaaa', runs.map(([, , ...style]) => [1000, 1000, ...style])]) ?? [] })).length + 60;
/** Faux quand choix, vues et mots mis en forme dépassent la place réservée. Un réglage qui en libère passe toujours. */
export const extrasFit = (extras: TableExtras, before?: TableExtras) => roomOf(extras) <= tableExtrasLimit || before !== undefined && roomOf(extras) <= roomOf(before);

export function writeDynamicStyle(style: DynamicStyle | undefined): Point[] {
  if (!style) return [];
  const bytes = new TextEncoder().encode(tableName(style.name));
  const points = [at(markerAddress, 1 + (style.asking ? 2 : 0) + (style.lanes ? 4 : 0))];
  if (style.group !== undefined) points.push(at(groupAddress, style.group + 1));
  style.columns.forEach((column, index) => { 
    const rank = rankedKinds.findIndex(kind => kind === column?.kind);
    if (column && rank > 0) points.push(at(columnAddress + index, rank + 16 * (column.list ?? 0)));
  });
  for (let index = 0; index < bytes.length; index += 3) {
    points.push(at(nameAddress + index / 3, (bytes[index] << 16) + ((bytes[index + 1] ?? 0) << 8) + (bytes[index + 2] ?? 0)));
  }
  return points;
}

/** Nom tel qu’il s’enregistre : une ligne, sans caractère de contrôle, coupé sans casser un caractère. */
export function tableName(value: string) {
  return Array.from(value.replace(/[\p{Cc}\s]+/gu, ' ').trim()).slice(0, tableNameLimit).join('').trim();
}

/** Le type suit sa colonne ; une colonne ajoutée est en texte. */
export function reorderDynamicStyle(style: DynamicStyle | undefined, columns: readonly (number | null)[]): DynamicStyle | undefined {
  if (!style) return;
  const { group, views, ...rest } = style;
  const to = (rank: number) => columns.indexOf(rank);
  const next = group === undefined ? -1 : columns.indexOf(group);
  return { ...rest, columns: columns.map(from => from === null ? undefined : style.columns[from]), ...(next >= 0 && { group: next }),
    ...(views && { views: views.map(({ group: grouped, sort, ...view }) => ({ ...view, ...(grouped !== undefined && to(grouped) >= 0 && { group: to(grouped) }),
      ...(sort && to(sort.column) >= 0 && { sort: { ...sort, column: to(sort.column) } }),
      filters: view.filters.flatMap(filter => to(filter.column) < 0 ? [] : [{ ...filter, column: to(filter.column) }]), hidden: view.hidden.map(to).filter(rank => rank >= 0) })) }) };
}
