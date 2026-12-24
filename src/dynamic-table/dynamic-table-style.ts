import type { Point } from '../model';

// Réglages d’un tableau dynamique, rangés dans `points` (voir table-style.ts) à des adresses qu’une version plus ancienne ignore :
// elle montre alors un tableau ordinaire. Toujours x = adresse × 256 + 1.
// 9500 : y = 1, plus 2 si la question de départ attend sa réponse, plus 4 si la vue « Colonnes » a été ajoutée.
// 9501 : y = rang de la colonne qui regroupe la vue « Colonnes », compté depuis 1.
// 9510 + colonne : y = type de la colonne, plus 16 × liste de choix proposée.
// 9600 et plus : nom du tableau, trois octets UTF-8 par point.

export const columnKinds = ['text', 'choice', 'check', 'date', 'person'] as const;
export type ColumnKind = typeof columnKinds[number];
export interface DynamicColumn { kind: ColumnKind; /** Rang d’une liste de `choiceLists`. */ list?: number }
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
      const kind = columnKinds[y % 16], list = Math.floor(y / 16);
      if (kind && kind !== 'text') columns[address - columnAddress] = { kind, ...(list > 0 && list < choiceLists.length && { list }) };
    } else if (address >= nameAddress && address < nameEnd) name[address - nameAddress] = y;
  }
  if (!(marker & 1)) return;
  const bytes = Array.from(name, part => part ? [part >> 16, part >> 8 & 255, part & 255] : []).flat().filter(Boolean);
  return { name: new TextDecoder().decode(new Uint8Array(bytes)), columns,
    ...(marker & 2 && { asking: true as const }), ...(marker & 4 && { lanes: true as const }), ...(group !== undefined && { group }) };
}

export function writeDynamicStyle(style: DynamicStyle | undefined): Point[] {
  if (!style) return [];
  const bytes = new TextEncoder().encode(tableName(style.name));
  const points = [at(markerAddress, 1 + (style.asking ? 2 : 0) + (style.lanes ? 4 : 0))];
  if (style.group !== undefined) points.push(at(groupAddress, style.group + 1));
  style.columns.forEach((column, index) => { if (column) points.push(at(columnAddress + index, columnKinds.indexOf(column.kind) + 16 * (column.list ?? 0))); });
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
  const { group, ...rest } = style;
  const next = group === undefined ? -1 : columns.indexOf(group);
  return { ...rest, columns: columns.map(from => from === null ? undefined : style.columns[from]), ...(next >= 0 && { group: next }) };
}
