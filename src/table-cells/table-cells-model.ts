import type { TableCell } from '../table-style';

export interface TableCellSelection {
  id: string;
  anchor: TableCell;
  focus: TableCell;
  /** Arrivée au clavier : le texte de la cellule est choisi, prêt à être remplacé. */
  selectText?: boolean;
}

export interface TableCellEdit extends TableCell { before: string; text: string }

export interface TableCellsControl {
  selection: TableCellSelection | null;
  change: (selection: TableCellSelection | null) => void;
  write: (id: string, edits: readonly TableCellEdit[]) => void;
}
