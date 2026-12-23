import { useRef } from 'react';
import { Dialog } from '../ui';

export interface AreaRemoval {
  /** Ce qui s’en va : une zone, un tableau, ou une ligne ou une colonne d’un tableau. */
  kind?: 'area' | 'table' | 'row' | 'column';
  title: string; count: number; mixed: boolean; uncovers?: boolean;
  /** Suite du choix quand la suppression ne porte pas sur la sélection. */
  run?: (content: 'keep' | 'remove') => void;
}

const words = {
  area: { one: 'zone', many: 'zones', she: true }, table: { one: 'tableau', many: 'tableaux', she: false },
  row: { one: 'ligne', many: 'lignes', she: true }, column: { one: 'colonne', many: 'colonnes', she: true },
};

/** Trois issues, dans l’ordre de lecture : garder le contenu, renoncer, tout supprimer. */
export function AreaRemovalDialog({ removal: { kind = 'area', title, count, mixed, uncovers }, onClose, onRemove }: {
  removal: AreaRemoval; onClose: () => void; onRemove: (content: 'keep' | 'remove') => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const several = count > 1;
  const { one, many, she } = words[kind];
  const name = several ? many : one;
  const Name = name[0].toUpperCase() + name.slice(1);
  const kept = kind === 'row' ? ' Gardés, ils se posent sous le tableau.' : kind === 'column' ? ' Gardés, ils se posent à droite du tableau.' : '';
  return <Dialog title={several ? `Supprimer ${count} ${many} ?` : title ? `Supprimer la zone « ${title} » ?` : `Supprimer ${she ? 'cette' : 'ce'} ${one} ?`}
    onClose={onClose} initialFocus={cancel}>
    <p>{several ? `Ces ${many} contiennent des objets.` : `${she ? 'Elle' : 'Il'} contient des objets.`} Voulez-vous les garder sur le tableau{kind === 'area' ? '' : ' blanc'} ?{kept}
      {mixed && ` Les autres objets sélectionnés ne sont supprimés qu’avec le contenu.`}</p>
    {uncovers && <p>{several ? 'Leur' : 'Son'} contenu comprend une étape masquée : la supprimer rendra visibles par tout le monde les commentaires qu’elle cache.</p>}
    <div className="dialog-actions area-removal-actions">
      <button type="button" className="button button-secondary" onClick={() => onRemove('keep')}>{Name} {she ? several ? 'seules' : 'seule' : several ? 'seuls' : 'seul'}</button>
      <button type="button" className="button button-secondary" ref={cancel} onClick={onClose}>Annuler</button>
      <button type="button" className="button button-danger area-removal-all" onClick={() => onRemove('remove')}>{Name} et {several ? 'leur' : 'son'} contenu</button>
    </div>
  </Dialog>;
}
