import { useEffect, useId, useRef, useState } from 'react';
import type { ApiRequest } from './model';

type VisitorRole = 'read' | 'contribute';
type VisitorLinkCapacity = 50 | 120;
interface VisitorLink {
  id: string;
  createdAt: string;
  expiresAt: string;
  protected?: true;
  role?: VisitorRole;
  noteComments?: true;
  maxSessions?: VisitorLinkCapacity;
}
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Le lien visiteur est momentanément indisponible.';
}

function clearPassphrase(input: HTMLInputElement | null) {
  if (input) input.value = '';
}

export default function VisitorLinkControls({ boardId, accountId, request, canContribute }: {
  boardId: string; accountId: string; request: ApiRequest; canContribute: boolean;
}) {
  const path = `/boards/${encodeURIComponent(boardId)}/visitor-link`;
  const [link, setLink] = useState<VisitorLink | null>();
  const [url, setUrl] = useState('');
  const [durationHours, setDurationHours] = useState<1 | 24 | 168>(24);
  const [role, setRole] = useState<VisitorRole>('read');
  const [capacity, setCapacity] = useState<VisitorLinkCapacity>(50);
  const [largeWorkshopAvailable, setLargeWorkshopAvailable] = useState(false);
  const [noteCommentsAvailable, setNoteCommentsAvailable] = useState(false);
  const [noteComments, setNoteComments] = useState(false);
  const [protect, setProtect] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const passphraseInput = useRef<HTMLInputElement>(null);
  const heading = useId();
  const roleHint = useId();
  const passphraseHint = useId();
  const controller = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const expiryChecked = useRef<string | null>(null);
  const contributionLink = link?.role === 'contribute';
  const copyableUrl = contributionLink && !canContribute ? '' : url;

  useEffect(() => {
    const lifecycle = new AbortController();
    controller.current = lifecycle;
    setLoading(true);
    setBusy(false);
    setFailure('');
    setUrl('');
    setProtect(false);
    setRole('read');
    setCapacity(50);
    setLargeWorkshopAvailable(false);
    setNoteComments(false);
    setNoteCommentsAvailable(false);
    pending.current = false;
    void request<{ link: VisitorLink | null; noteCommentsAvailable?: true; largeWorkshopAvailable?: true }>(path, 'GET', undefined,
      AbortSignal.any([lifecycle.signal, AbortSignal.timeout(8000)]),
      { 'X-MonApp-Account': accountId, 'X-MonApp-Visitor-Note-Comments': '1', 'X-MonApp-Visitor-Link-Capacity': '1' })
      .then(result => {
        if (lifecycle.signal.aborted) return;
        setLink(result.link);
        setNoteCommentsAvailable(result.noteCommentsAvailable === true);
        setLargeWorkshopAvailable(result.largeWorkshopAvailable === true);
      }).catch(error => { if (!lifecycle.signal.aborted) setFailure(errorText(error)); })
      .finally(() => { if (!lifecycle.signal.aborted) setLoading(false); });
    return () => {
      lifecycle.abort();
      controller.current = null;
      clearPassphrase(passphraseInput.current);
    };
  }, [accountId, path, refresh, request]);

  useEffect(() => {
    if (!canContribute) {
      setRole('read');
      setNoteComments(false);
    }
  }, [canContribute]);

  useEffect(() => {
    const field = passphraseInput.current;
    return () => clearPassphrase(field);
  }, [protect]);

  useEffect(() => {
    if (!link || expiryChecked.current === link.id) return;
    const timer = window.setTimeout(() => {
      expiryChecked.current = link.id;
      setUrl('');
      setRefresh(value => value + 1);
    }, Math.max(0, Date.parse(link.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [link]);

  async function change() {
    const lifecycle = controller.current;
    if (!lifecycle || pending.current || loading || link === undefined) return;
    pending.current = true;
    setBusy(true);
    setFailure('');
    setNotice('');
    const requestedRole = canContribute ? role : 'read';
    const requestedCapacity = largeWorkshopAvailable ? capacity : 50;
    const requestedComments = requestedRole === 'contribute' && noteCommentsAvailable && noteComments;
    const body = { durationHours, ...(canContribute && { role: requestedRole }),
      ...(requestedCapacity === 120 && { maxSessions: requestedCapacity }),
      ...(requestedComments && { noteComments: true }),
      ...(!link && protect && { passphrase: passphraseInput.current?.value ?? '' }) };
    clearPassphrase(passphraseInput.current);
    try {
      const signal = AbortSignal.any([lifecycle.signal, AbortSignal.timeout(8000)]);
      const headers = { 'X-MonApp-Account': accountId };
      if (link) {
        await request(`${path}/${encodeURIComponent(link.id)}`, 'DELETE', undefined, signal, headers);
        if (lifecycle.signal.aborted) return;
        setLink(null);
        setUrl('');
        setNotice('Lien retiré.');
        setRefresh(value => value + 1);
      } else {
        const result = await request<{ link: VisitorLink; token: string }>(path, 'POST', body, signal, headers);
        if (lifecycle.signal.aborted) return;
        setProtect(false);
        setLink(result.link);
        const confirmedRole = result.link.role ?? 'read';
        if (confirmedRole !== requestedRole || (result.link.noteComments === true) !== requestedComments) {
          setFailure('Le droit du lien ne correspond pas au choix. Retirez le lien et créez-en un nouveau.');
          return;
        }
        if ((result.link.maxSessions ?? 50) !== requestedCapacity) {
          setFailure('La capacité du lien ne correspond pas au choix. Retirez le lien et créez-en un nouveau.');
          return;
        }
        const destination = new URL('/visiteur', window.location.origin);
        destination.hash = new URLSearchParams({ visiteur: result.token,
          ...(confirmedRole === 'contribute' && { contribution: '1' }) }).toString();
        setUrl(destination.href);
      }
    } catch (error) {
      if (!lifecycle.signal.aborted) {
        setFailure(errorText(error));
        const invalidPassphrase = !link && protect && typeof error === 'object' && error !== null && 'status' in error && error.status === 400;
        if (!invalidPassphrase) setLink(undefined);
        setUrl('');
      }
    } finally {
      if (!lifecycle.signal.aborted) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function copy() {
    if (!copyableUrl) return;
    try { await navigator.clipboard.writeText(copyableUrl); setNotice('Lien visiteur copié.'); }
    catch { input.current?.focus(); input.current?.select(); }
  }

  return <section className="visitor-link-controls" aria-labelledby={heading}>
    <h3 id={heading}>Lien visiteur sans compte</h3>
    <p className="field-hint">{canContribute || contributionLink
      ? 'Les personnes qui disposent du lien peuvent ouvrir ce tableau sans se connecter.'
      : 'Les personnes qui disposent du lien peuvent ouvrir ce tableau en lecture seule, sans se connecter.'}</p>
    {loading && <p className="field-hint" role="status">Chargement du lien visiteur…</p>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {!loading && link === undefined && <button type="button" className="text-button" onClick={() => setRefresh(value => value + 1)}>Actualiser le lien visiteur</button>}
    {!loading && link === null && <form className="visitor-link-setup" onSubmit={event => { event.preventDefault(); void change(); }}>
      {canContribute && <>
        <div className="visitor-link-actions"><label>Droit du lien visiteur
          <select value={role} aria-describedby={roleHint} disabled={busy}
            onChange={event => {
              const nextRole = event.currentTarget.value === 'contribute' ? 'contribute' : 'read';
              setRole(nextRole);
              if (nextRole === 'read') setNoteComments(false);
            }}>
            <option value="read">Lecture seule</option><option value="contribute">Peut contribuer</option>
          </select>
        </label></div>
        <p id={roleHint} className="field-hint">Avec « Peut contribuer », les visiteurs ajoutent, modifient, déplacent et suppriment le contenu du tableau, sauf les objets verrouillés ou réservés aux membres.</p>
        {noteCommentsAvailable && role === 'contribute' && <label className="checkbox-field">
          <input type="checkbox" checked={noteComments} disabled={busy} onChange={event => setNoteComments(event.currentTarget.checked)}/>
          Autoriser les commentaires visiteurs
        </label>}
      </>}
      <label className="checkbox-field"><input type="checkbox" checked={protect} disabled={busy} onChange={event => {
        clearPassphrase(passphraseInput.current);
        setProtect(event.currentTarget.checked);
        setFailure('');
      }}/> Protéger par une phrase secrète</label>
      {protect && <div className="visitor-link-passphrase">
        <label>Phrase secrète<input ref={passphraseInput} type="password" autoComplete="new-password" required disabled={busy} aria-describedby={passphraseHint}/></label>
        <p id={passphraseHint} className="field-hint">Au moins 12 caractères visibles et au plus 256 octets. Transmettez la phrase séparément du lien.</p>
      </div>}
      <div className="visitor-link-actions">
        {largeWorkshopAvailable && <label>Capacité du lien<select value={capacity} disabled={busy}
          onChange={event => setCapacity(event.currentTarget.value === '120' ? 120 : 50)}>
          <option value="50">50 invités</option><option value="120">120 invités</option>
        </select></label>}
        <label>Durée du lien<select value={durationHours} disabled={busy} onChange={event => setDurationHours(Number(event.currentTarget.value) as typeof durationHours)}>
          <option value="1">1 heure</option><option value="24">24 heures</option><option value="168">7 jours</option>
        </select></label>
        <button type="submit" className="button button-secondary" disabled={busy}>Créer un lien visiteur</button>
      </div>
    </form>}
    {!loading && link && <>
      {(canContribute || contributionLink) && <p className="field-hint">Accès du lien <strong>{contributionLink ? 'Peut contribuer' : 'Lecture seule'}</strong></p>}
      {(largeWorkshopAvailable || link.maxSessions === 120) && <p className="field-hint">Capacité du lien : {link.maxSessions ?? 50} invités</p>}
      {contributionLink && link.noteComments && <p className="field-hint">Commentaires visiteurs autorisés pour ce lien.</p>}
      {contributionLink && !canContribute && <p className="field-hint">La contribution est indisponible sur ce tableau.</p>}
      {link.protected && <p className="field-hint">Lien protégé par une phrase secrète. Pour changer de phrase, retirez ce lien puis créez-en un nouveau.</p>}
      <div className="visitor-link-actions"><p className="field-hint">Expire le {dateFormat.format(new Date(link.expiresAt))}.</p>
        <button type="button" className="button button-danger" disabled={busy} onClick={() => void change()}>Retirer le lien visiteur</button></div>
      {copyableUrl && <div className="invitation-output"><label>{contributionLink ? 'Lien de contribution' : 'Lien de lecture seule'}<input ref={input} readOnly value={copyableUrl} onFocus={event => event.currentTarget.select()}/></label>
        <button type="button" className="button button-primary" onClick={() => void copy()}>Copier le lien visiteur</button></div>}
      {!copyableUrl && !failure && (!contributionLink || canContribute) && <p className="field-hint">Utilisez l’adresse copiée lors de la création, ou retirez ce lien pour en créer un nouveau.</p>}
    </>}
    {notice && <p className="field-hint" role="status">{notice}</p>}
  </section>;
}
