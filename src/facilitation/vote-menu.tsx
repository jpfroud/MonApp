import { ChartColumn, Eye, Trash2 } from 'lucide-react';
import type { BoardContextAction } from '../BoardContextMenu';
import { t } from '../i18n/text.ts';

/** Suite du menu « Vote » : lire les votes terminés et, pour qui anime, les supprimer. Grisé tant qu’aucun vote n’est terminé. */
export const voteMenuActions = ({ finished, open, shown, openResults, show, hide, title, remove }: {
  finished: boolean;
  /** Un vote en cours cache les totaux des précédents sur le tableau. */
  open: boolean;
  shown: boolean;
  openResults: () => void;
  show: () => void;
  hide: () => void;
  /** Nom de la première commande chez qui anime, à côté de « Lancer un vote ». */
  title?: string;
  remove?: () => void;
}): BoardContextAction[] => [
  { label: title ?? t('Afficher la page de résultats'), icon: <ChartColumn size={16}/>, disabled: !finished, run: openResults },
  { label: t('Afficher les votes'), icon: <Eye size={16}/>, disabled: !finished || open, checked: shown, checkType: 'checkbox', run: shown ? hide : show },
  ...(remove ? [{ label: t('Supprimer des votes'), icon: <Trash2 size={16}/>, disabled: !finished, run: remove }] : []),
];
