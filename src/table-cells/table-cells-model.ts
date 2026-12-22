import type { TableCell } from '../table-style';

export interface TableCellSelection {
  id: string;
  anchor: TableCell;
  focus: TableCell;
  /** Arrivée au clavier : le texte de la cellule est choisi, prêt à être remplacé. */
  selectText?: boolean;
  /** Texte refusé par le serveur, rendu à la cellule pour ne pas le perdre. */
  refused?: string;
}

/** `base` est le contenu du tableau au début de la saisie : il permet de suivre une ligne déplacée entre-temps. */
export interface TableCellEdit extends TableCell { before: string; text: string; base?: string }

export interface TableCellsControl {
  selection: TableCellSelection | null;
  change: (selection: TableCellSelection | null) => void;
  write: (id: string, edits: readonly TableCellEdit[]) => void;
  onDraft?: (dirty: boolean) => void;
}
