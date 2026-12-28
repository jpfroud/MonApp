import { useRef } from 'react';
import type { StickyContentKind } from '../sticky-content-notice';
import { Dialog } from '../ui';
import { t } from '../i18n/text.ts';

/** Prévient, la première fois, qu’un post-it montre du texte ou un croquis, pas les deux. */
export function StickyContentDialog({ kind, close, confirm }: { kind: StickyContentKind; close: () => void; confirm: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const sketch = kind === 'sketch';
  return <Dialog title={sketch ? t('Remplacer le texte par un croquis\u00a0?') : t('Effacer le croquis\u00a0?')} icon="note" onClose={close} initialFocus={cancel}>
    <p>{sketch ? t('Le texte de ce post-it s’efface quand vous terminez le croquis.') : t('Le croquis de ce post-it s’efface pour laisser la place au texte.')}{' '}
      {t('Ctrl+Z, ou la flèche d’annulation du tableau, le rend. Ce message ne revient pas.')}</p>
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" ref={cancel} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" onClick={confirm}>{sketch ? t('Passer au croquis') : t('Revenir au texte')}</button>
    </div>
  </Dialog>;
}
