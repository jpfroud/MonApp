import { useRef } from 'react';
import { Dialog } from '../ui';

/** Changer le type d’un post-it retire ses réactions pour de bon : le dire avant. */
export function ReactionLossDialog({ tags, close, convert }: { tags: number; close: () => void; convert: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  return <Dialog title={'Changer le type de ce post-it\u00a0?'} icon="note" onClose={close} initialFocus={cancel}>
    <p>Ses réactions seront retirées, et Annuler ne les rendra pas.
      {tags > 0 && (tags === 1 ? ' Son étiquette part aussi, mais Annuler la rendra.' : ' Ses étiquettes partent aussi, mais Annuler les rendra.')}</p>
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" ref={cancel} onClick={close}>Annuler</button>
      <button type="button" className="button button-primary" onClick={convert}>Changer le type</button>
    </div>
  </Dialog>;
}
