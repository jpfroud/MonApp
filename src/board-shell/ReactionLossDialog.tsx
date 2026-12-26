import { useRef } from 'react';
import { Dialog } from '../ui';
import { plural, t } from '../i18n/text.ts';

/** Changer le type d’un post-it retire ses réactions pour de bon : le dire avant. */
export function ReactionLossDialog({ tags, notes = 1, close, convert }: { tags: number; notes?: number; close: () => void; convert: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  return <Dialog title={plural(notes, 'Changer le type de ce post-it\u00a0?', 'Changer le type de ces post-it\u00a0?')} icon="note" onClose={close} initialFocus={cancel}>
    <p>{notes > 1 ? t('Leurs réactions seront retirées, et Annuler ne les rendra pas.') : t('Ses réactions seront retirées, et Annuler ne les rendra pas.')}
      {tags > 0 && (notes > 1 ? t(' Les étiquettes partent aussi, mais Annuler les rendra.') : plural(tags, ' Son étiquette part aussi, mais Annuler la rendra.', ' Ses étiquettes partent aussi, mais Annuler les rendra.'))}</p>
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" ref={cancel} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" onClick={convert}>{t('Changer le type')}</button>
    </div>
  </Dialog>;
}
