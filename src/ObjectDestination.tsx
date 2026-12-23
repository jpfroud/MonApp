import { ExternalLink } from 'lucide-react';
import { useContext, useState, type FormEvent, type MouseEvent, type RefObject } from 'react';
import { maxObjectLinkLength, normalizeObjectLink } from '../server/object-link.mjs';
import { OpenLinkContext } from './links/open-link';
import { completeWebAddress, siteOf } from './links/web-address.ts';

type Draft = { base: string | undefined; text: string };

/** Lien d’un objet. Avec `objectId`, le bouton rond que le canevas pose sur l’objet ; sinon, le lien écrit du panneau. */
export function ObjectDestinationLink({ url, objectId, selected }: { url?: string | null; objectId?: string; selected?: boolean }) {
  const open = useContext(OpenLinkContext);
  const href = normalizeObjectLink(url);
  if (!href) return null;
  const follow = open && { onClick: (event: MouseEvent<HTMLAnchorElement>) => open(href, event),
    onAuxClick: (event: MouseEvent<HTMLAnchorElement>) => { if (event.button === 1) open(href, event); } };
  if (objectId) return <a className="object-link-button" data-object-id={objectId} data-selected={selected || undefined} hidden draggable={false}
    href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" title={`Ouvrir ${siteOf(href)}`} {...follow}>
    <span className="object-link-button__label">Ouvrir</span>
    <span className="object-link-button__site">{siteOf(href)}</span>
    <ExternalLink size={14} aria-hidden="true"/>
  </a>;
  return <a className="object-destination-link" href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" {...follow}>
    Ouvrir le lien associé<span className="sr-only"> dans un nouvel onglet</span>
  </a>;
}

export default function ObjectDestination({ url, editable, update, inputRef }: {
  url?: string | null;
  editable: boolean;
  update: (url: string | null) => boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const current = normalizeObjectLink(url);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const text = draft?.text ?? current ?? '';
  const changed = draft && draft.base !== current;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editable || !draft || changed) return;
    const next = completeWebAddress(text);
    if (!next) { setError('Saisissez une adresse HTTP ou HTTPS, par exemple exemple.fr/page.'); return; }
    if (update(next)) { setDraft(null); setError(''); }
  }

  if (!editable && !current) return null;
  return <section className="object-destination" aria-label="Lien associé">
    {current && <ObjectDestinationLink url={current}/>}
    {editable && <form onSubmit={save}>
      <label>Lien associé<input type="text" inputMode="url" autoComplete="url" value={text} maxLength={maxObjectLinkLength} ref={inputRef}
        onChange={event => { setDraft({ base: draft ? draft.base : current, text: event.currentTarget.value }); setError(''); }}/></label>
      {changed && <p className="form-error" role="status">Le lien a changé. Relisez l’adresse actuelle. <button type="button" className="text-button" onClick={() => setDraft(null)}>Relire le lien</button></p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="button-row">
        <button type="submit" className="button button-secondary" disabled={!draft || !text.trim() || Boolean(changed)}>Enregistrer le lien</button>
        {current && <button type="button" className="text-button" disabled={Boolean(changed)} onClick={() => {
          if (update(null)) { setDraft(null); setError(''); }
        }}>Retirer le lien</button>}
      </div>
    </form>}
  </section>;
}
