import { useRef } from 'react';
import { Dialog } from '../ui';

/** Trois issues, dans l’ordre de lecture : garder le contenu, renoncer, tout supprimer. */
export function AreaRemovalDialog({ title, count, mixed, uncovers, onClose, onRemove }: {
  title: string; count: number; mixed: boolean; uncovers?: boolean; onClose: () => void; onRemove: (content: 'keep' | 'remove') => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const several = count > 1;
  return <Dialog title={several ? `Supprimer ${count} zones ?` : title ? `Supprimer la zone « ${title} » ?` : 'Supprimer cette zone ?'}
    onClose={onClose} initialFocus={cancel}>
    <p>{several ? 'Ces zones contiennent des objets. Voulez-vous les garder sur le tableau ?'
      : 'Elle contient des objets. Voulez-vous les garder sur le tableau ?'}
      {mixed && ' Les autres objets sélectionnés ne sont supprimés qu’avec le contenu.'}</p>
    {uncovers && <p>{several ? 'Leur' : 'Son'} contenu comprend une étape masquée : la supprimer rendra visibles par tout le monde les commentaires qu’elle cache.</p>}
    <div className="dialog-actions area-removal-actions">
      <button type="button" className="button button-secondary" onClick={() => onRemove('keep')}>{several ? 'Zones seules' : 'Zone seule'}</button>
      <button type="button" className="button button-secondary" ref={cancel} onClick={onClose}>Annuler</button>
      <button type="button" className="button button-danger area-removal-all" onClick={() => onRemove('remove')}>{several ? 'Zones et leur contenu' : 'Zone et son contenu'}</button>
    </div>
  </Dialog>;
}
