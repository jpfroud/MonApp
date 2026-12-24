import { ChartColumn, Eye } from 'lucide-react';
import type { BoardContextAction } from '../BoardContextMenu';
import { t } from '../i18n/text.ts';

/** Menu « Vote » de qui n’anime pas : lire, jamais lancer ni clore. Grisé tant qu’aucun vote n’est terminé. */
export const voteMenuActions = ({ finished, open, shown, openResults, show, hide }: {
  finished: boolean;
  /** Un vote en cours cache les totaux des précédents sur le tableau. */
  open: boolean;
  shown: boolean;
  openResults: () => void;
  show: () => void;
  hide: () => void;
}): BoardContextAction[] => [
  { label: t('Afficher la page de résultats'), icon: <ChartColumn size={16}/>, disabled: !finished, run: openResults },
  { label: t('Afficher les votes'), icon: <Eye size={16}/>, disabled: !finished || open, checked: shown, checkType: 'checkbox', run: shown ? hide : show },
];
