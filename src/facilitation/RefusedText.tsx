import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog } from '../ui';
import './facilitation.css';
import { plural, t } from '../i18n/text.ts';
import { fieldOpen } from '../typing/unasked-close.ts';

/** Textes restés sans enregistrement : l’outil a été masqué, ou le plan s’est fermé. La fenêtre s’ouvre pendant la frappe. */
export default function RefusedText({ texts: given, reason, close }: { texts: readonly string[]; reason: string; close: () => void }) {
  /** Lu avant que la fenêtre prenne le clavier : la personne écrivait ailleurs, ou allait le faire. Ce qu’elle tape encore s’ajoute ici. */
  const [interrupts] = useState(fieldOpen);
  const [suite, setSuite] = useState('');
  const texts = suite.trim() ? [...given, suite] : given;
  const [copied, setCopied] = useState<string | false>();
  const field = useRef<HTMLTextAreaElement>(null);
  const text = texts.join('\n\n');
  // Le texte entier reste choisi, prêt à copier.
  useLayoutEffect(() => { if (document.activeElement === field.current) field.current?.select(); }, [text]);
  const type = (event: KeyboardEvent) => {
    if (!interrupts || (event.ctrlKey || event.metaKey || event.altKey) && !event.getModifierState('AltGraph')) return;
    const { key } = event;
    if ([...key].length === 1) setSuite(current => current + key);
    else if (key === 'Enter') setSuite(current => current && `${current}\n`);
    else if (key === 'Backspace') setSuite(current => [...current].slice(0, -1).join(''));
    else return;
    event.preventDefault();
  };
  return <Dialog title={plural(texts.length, 'Texte non ajouté', 'Textes non ajoutés')} icon="note" initialFocus={field} byButton onClose={close}>
    <p className="dialog-subtitle">{t('{reason} Gardez votre texte avant de fermer.', { reason })}</p>
    <textarea ref={field} className="refused-text" readOnly onKeyDown={type} rows={Math.min(8, text.split('\n').length + 1)} aria-label={t('Votre texte')} value={text} onFocus={event => event.target.select()}/>
    {copied === false && <p className="form-error" role="alert">{t('Le texte n’a pas pu être copié. Sélectionnez-le, puis copiez-le.')}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" onClick={close}>{t('Fermer')}</button>
      <button type="button" className="button button-primary" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(text), () => setCopied(false))}>
        <span aria-live="polite">{copied === text ? t('Texte copié') : t('Copier le texte')}</span></button>
    </div>
  </Dialog>;
}
