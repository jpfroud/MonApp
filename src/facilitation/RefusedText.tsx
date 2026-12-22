import { useState } from 'react';
import { Dialog } from '../ui';
import './facilitation.css';

/** Texte de post-it que le serveur a refusés : l’outil a été masqué avant leur enregistrement. */
export default function RefusedText({ texts, reason, close }: { texts: readonly string[]; reason: string; close: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = texts.join('\n\n');
  return <Dialog title={texts.length > 1 ? 'Textes non ajoutés' : 'Texte non ajouté'} icon="note" onClose={close}>
    <p className="dialog-subtitle">{reason} Gardez votre texte avant de fermer.</p>
    <textarea className="refused-text" readOnly rows={Math.min(8, text.split('\n').length + 1)} aria-label="Votre texte" value={text} onFocus={event => event.target.select()}/>
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" onClick={close}>Fermer</button>
      <button type="button" className="button button-primary" autoFocus onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}>
        <span aria-live="polite">{copied ? 'Texte copié' : 'Copier le texte'}</span></button>
    </div>
  </Dialog>;
}
