import { useRef } from 'react';
import { Dialog } from '../ui';
import { t } from '../i18n/text.ts';

export interface AreaRemoval {
  /** Ce qui s’en va : une zone, un tableau, ou une ligne ou une colonne d’un tableau. */
  kind?: 'area' | 'table' | 'row' | 'column';
  title: string; count: number; mixed: boolean; uncovers?: boolean;
  /** Ce qui partirait, au moment où la question se pose. */
  known?: ReadonlySet<string>;
  /** Suite du choix quand la suppression ne porte pas sur la sélection. */
  run?: (content: 'keep' | 'remove') => void;
}

/** Une phrase entière par nature d’objet : l’accord ne se compose pas d’une langue à l’autre. */
const words = {
  area: { ask: t('Supprimer cette zone ?'), askAll: (count: number) => t('Supprimer {count} zones ?', { count }),
    body: t('Elle contient des objets. Voulez-vous les garder sur le tableau ?'), bodyAll: t('Ces zones contiennent des objets. Voulez-vous les garder sur le tableau ?'),
    alone: t('Zone seule'), aloneAll: t('Zones seules'), whole: t('Zone et son contenu'), wholeAll: t('Zones et leur contenu') },
  table: { ask: t('Supprimer ce tableau ?'), askAll: (count: number) => t('Supprimer {count} tableaux ?', { count }),
    body: t('Il contient des objets. Voulez-vous les garder sur le tableau blanc ?'), bodyAll: t('Ces tableaux contiennent des objets. Voulez-vous les garder sur le tableau blanc ?'),
    alone: t('Tableau seul'), aloneAll: t('Tableaux seuls'), whole: t('Tableau et son contenu'), wholeAll: t('Tableaux et leur contenu') },
  row: { ask: t('Supprimer cette ligne ?'), askAll: (count: number) => t('Supprimer {count} lignes ?', { count }),
    body: t('Elle contient des objets. Voulez-vous les garder sur le tableau blanc ?'), bodyAll: t('Ces lignes contiennent des objets. Voulez-vous les garder sur le tableau blanc ?'),
    alone: t('Ligne seule'), aloneAll: t('Lignes seules'), whole: t('Ligne et son contenu'), wholeAll: t('Lignes et leur contenu') },
  column: { ask: t('Supprimer cette colonne ?'), askAll: (count: number) => t('Supprimer {count} colonnes ?', { count }),
    body: t('Elle contient des objets. Voulez-vous les garder sur le tableau blanc ?'), bodyAll: t('Ces colonnes contiennent des objets. Voulez-vous les garder sur le tableau blanc ?'),
    alone: t('Colonne seule'), aloneAll: t('Colonnes seules'), whole: t('Colonne et son contenu'), wholeAll: t('Colonnes et leur contenu') },
};

/** Trois issues, dans l’ordre de lecture : garder le contenu, renoncer, tout supprimer. */
export function AreaRemovalDialog({ removal: { kind = 'area', title, count, mixed, uncovers }, onClose, onRemove }: {
  removal: AreaRemoval; onClose: () => void; onRemove: (content: 'keep' | 'remove') => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const several = count > 1;
  const text = words[kind];
  const kept = kind === 'row' ? t(' Gardés, ils se posent sous le tableau.') : kind === 'column' ? t(' Gardés, ils se posent à droite du tableau.') : '';
  return <Dialog title={several ? text.askAll(count) : title ? t('Supprimer la zone « {title} » ?', { title }) : text.ask}
    onClose={onClose} initialFocus={cancel}>
    <p>{several ? text.bodyAll : text.body}{kept}
      {mixed && t(' Les autres objets sélectionnés ne sont supprimés qu’avec le contenu.')}</p>
    {uncovers && <p>{several ? t('Leur contenu comprend une étape masquée : la supprimer rendra visibles par tout le monde les commentaires qu’elle cache.') : t('Son contenu comprend une étape masquée : la supprimer rendra visibles par tout le monde les commentaires qu’elle cache.')}</p>}
    <div className="dialog-actions area-removal-actions">
      <button type="button" className="button button-secondary" onClick={() => onRemove('keep')}>{several ? text.aloneAll : text.alone}</button>
      <button type="button" className="button button-secondary" ref={cancel} onClick={onClose}>{t('Annuler')}</button>
      <button type="button" className="button button-danger area-removal-all" onClick={() => onRemove('remove')}>{several ? text.wholeAll : text.whole}</button>
    </div>
  </Dialog>;
}
