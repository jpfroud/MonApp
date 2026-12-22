import { useRef, useState } from 'react';
import { Dialog } from '../ui';
import './facilitation.css';

/** Textes que le serveur a refusés : l’outil a été masqué avant leur enregistrement. La fenêtre s’ouvre pendant la frappe. */
export default function RefusedText({ texts, reason, close }: { texts: readonly string[]; reason: string; close: () => void }) {
  const [copied, setCopied] = useState<boolean>();
  const field = useRef<HTMLTextAreaElement>(null);
  const text = texts.join('\n\n');
  return <Dialog title={texts.length > 1 ? 'Textes non ajoutés' : 'Texte non ajouté'} icon="note" initialFocus={field} onClose={close}>
    <p className="dialog-subtitle">{reason} Gardez votre texte avant de fermer.</p>
    <textarea ref={field} className="refused-text" readOnly rows={Math.min(8, text.split('\n').length + 1)} aria-label="Votre texte" value={text} onFocus={event => event.target.select()}/>
    {copied === false && <p className="form-error" role="alert">Le texte n’a pas pu être copié. Sélectionnez-le, puis copiez-le.</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" onClick={close}>Fermer</button>
      <button type="button" className="button button-primary" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}>
        <span aria-live="polite">{copied ? 'Texte copié' : 'Copier le texte'}</span></button>
    </div>
  </Dialog>;
}
