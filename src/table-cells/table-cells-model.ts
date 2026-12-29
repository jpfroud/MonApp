import type { BoardObject } from '../model';
import type { TableRows } from '../table';
import type { CellTextStep } from './cell-word-formats';
import type { TableAxis, TableContentChange } from '../table-structure';
import { rangesMeet, tableRange, type TableCell, type TableRange, type TableStyle } from '../table-style.ts';

export interface TableCellSelection {
  id: string;
  anchor: TableCell;
  focus: TableCell;
  /** Arrivée au clavier : le texte de la cellule est choisi, prêt à être remplacé. */
  selectText?: boolean;
  /** Cellule choisie sans être ouverte : son texte reste peint, la première lettre le remplace. */
  chosen?: true;
  /** Ligne ou colonne entière, choisie par sa poignée : Suppr la retire, Ctrl+D la double. */
  axis?: TableAxis;
  /** Cellules ajoutées une à une par Ctrl+clic. */
  more?: readonly TableCell[];
  /** Lettres tapées avant l’arrivée de cette cellule. */
  typed?: string;
  /** Texte refusé par le serveur, rendu à la cellule pour ne pas le perdre. */
  refused?: string;
}

/** `base` est le contenu du tableau au début de la saisie : il permet de suivre une ligne déplacée entre-temps. */
export interface TableCellEdit extends TableCell { before: string; text: string; base?: string; /** Valeur que cette personne vient de mettre ici d’un geste, après le début de la frappe à l’écran. */ own?: string; steps?: readonly CellTextStep[]; /** Une valeur collée remplace la cellule : ses mots mis en forme et ses liens partent avec l’ancien texte. */ replaced?: true }

export interface TableCellsControl {
  selection: TableCellSelection | null;
  change: (selection: TableCellSelection | null) => void;
  write: (id: string, edits: readonly TableCellEdit[]) => void | Promise<boolean>;
  /** Change le tableau tel qu’il est au moment d’écrire ; `next` peut être rejoué si quelqu’un a écrit entre-temps. */
  edit: (id: string, next: (table: BoardObject, rows: TableRows, fields?: readonly { formula?: unknown }[] | null) => TableContentChange | string, /** Texte à rendre à la personne si l’écriture est refusée. */ typed?: string) => void | Promise<void>;
  /** Vérifie, au moment de copier, que le contenu peut l’être ; dit pourquoi sinon. */
  canCopy?: () => boolean;
  /** Figer et masquer des lignes et des colonnes ; absent face à un serveur plus ancien. */
  views?: boolean;
  /** Met en forme quelques mots d’une cellule ; absent face à un serveur qui ne les garde pas, et pour un visiteur. */
  words?: boolean;
  onDraft?: (dirty: boolean) => void;
  /** Pose un post-it au milieu de cette cellule et l’ouvre à la saisie. */
  addNote?: (id: string, cell: TableCell) => void;
  /** Rend à la personne un texte qui n’a pas trouvé sa cellule. */
  giveBack?: (text: string) => void;
  /** La saisie s’est fermée au milieu d’une phrase, sans son auteur : ce texte part s’enregistrer, la suite reste à recueillir. */
  interrupted?: (text: string) => void;
  /** Double le tableau choisi. */
  duplicate?: () => void;
}

/** Tous les rectangles choisis : la plage, puis les cellules ajoutées par Ctrl+clic. */
export function selectedRanges(style: TableStyle, { anchor, focus, more }: Pick<TableCellSelection, 'anchor' | 'focus' | 'more'>): TableRange[] {
  const ranges = [tableRange(style, anchor, focus)];
  for (const cell of more ?? []) {
    const range = tableRange(style, cell);
    if (!ranges.some(other => rangesMeet(other, range))) ranges.push(range);
  }
  return ranges;
}
