import { useId } from 'react';

/** Choix d’un dossier entier. Le navigateur demande sa propre confirmation ; rien n’est envoyé à ce moment. */
export function FolderInput({ disabled, choose, autoFocus }: { disabled: boolean; choose: (files: File[]) => void; autoFocus?: boolean }) {
  const id = useId();
  const supported = 'webkitdirectory' in HTMLInputElement.prototype;
  return <div className="mural-folder">
    <label htmlFor={id}>Dossier produit par l’outil d’extraction</label>
    <input id={id} type="file" multiple disabled={disabled || !supported} autoFocus={autoFocus} aria-describedby={`${id}-aide`}
      ref={input => { input?.setAttribute('webkitdirectory', ''); }}
      onChange={event => { const files = [...event.currentTarget.files ?? []]; event.currentTarget.value = ''; if (files.length) choose(files); }}/>
    <p className="field-hint" id={`${id}-aide`}>{supported ? 'Celui qui contient «\u00a0export.json\u00a0». Il est lu sur cet appareil : seuls les tableaux que vous importez sont envoyés à Canevif.'
      : 'Ce navigateur ne sait pas choisir un dossier. Utilisez un ordinateur.'}</p>
  </div>;
}

export function WorkProgress({ label, done, total, stop }: { label: string; done: number; total: number; stop: () => void }) {
  return <div className="mural-progress">
    <p role="status">{label} : {done} sur {total}</p>
    <progress max={total} value={done} aria-label={label}/>
    <button type="button" className="button button-secondary" onClick={stop}>Arrêter</button>
  </div>;
}

export const plural = (count: number, one: string, many: string) => `${count.toLocaleString('fr-FR')} ${count > 1 ? many : one}`;
