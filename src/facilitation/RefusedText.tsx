import { useLayoutEffect, useRef, useState } from 'react';
import { Dialog } from '../ui';
import './facilitation.css';
import { plural, t } from '../i18n/text.ts';
import { fieldOpen } from '../typing/unasked-close.ts';

/** Textes restés sans enregistrement : l’outil a été masqué, ou le plan s’est fermé. La fenêtre s’ouvre pendant la frappe. */
export default function RefusedText({ texts, reason, close, tookKeyboard }: { texts: readonly string[]; reason: string; close: () => void; tookKeyboard?: () => void }) {
  /** Lu avant que la fenêtre prenne le clavier : quelqu’un écrivait, ou allait écrire. */
  const [interrupts] = useState(fieldOpen);
  useLayoutEffect(() => { if (interrupts) tookKeyboard?.(); }, []);
  const [copied, setCopied] = useState<string | false>();
  const field = useRef<HTMLTextAreaElement>(null);
  const text = texts.join('\n\n');
  return <Dialog title={plural(texts.length, 'Texte non ajouté', 'Textes non ajoutés')} icon="note" initialFocus={field} byButton onClose={close}>
    <p className="dialog-subtitle">{t('{reason} Gardez votre texte avant de fermer.', { reason })}</p>
    <textarea ref={field} className="refused-text" readOnly rows={Math.min(8, text.split('\n').length + 1)} aria-label={t('Votre texte')} value={text} onFocus={event => event.target.select()}/>
    {copied === false && <p className="form-error" role="alert">{t('Le texte n’a pas pu être copié. Sélectionnez-le, puis copiez-le.')}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" onClick={close}>{t('Fermer')}</button>
      <button type="button" className="button button-primary" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(text), () => setCopied(false))}>
        <span aria-live="polite">{copied === text ? t('Texte copié') : t('Copier le texte')}</span></button>
    </div>
  </Dialog>;
}
