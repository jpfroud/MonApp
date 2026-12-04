import { useEffect, useId, useRef, useState } from 'react';
import type { ApiRequest } from './model';

interface VisitorLink { id: string; createdAt: string; expiresAt: string; protected?: true }
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Le lien visiteur est momentanément indisponible.';
}

function clearPassphrase(input: HTMLInputElement | null) {
  if (input) input.value = '';
}

export default function VisitorLinkControls({ boardId, request }: { boardId: string; request: ApiRequest }) {
  const path = `/boards/${encodeURIComponent(boardId)}/visitor-link`;
  const [link, setLink] = useState<VisitorLink | null>();
  const [url, setUrl] = useState('');
  const [durationHours, setDurationHours] = useState<1 | 24 | 168>(24);
  const [protect, setProtect] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const passphraseInput = useRef<HTMLInputElement>(null);
  const heading = useId();
  const passphraseHint = useId();
  const controller = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const expiryChecked = useRef<string | null>(null);

  useEffect(() => {
    const lifecycle = new AbortController();
    controller.current = lifecycle;
    setLoading(true);
    setBusy(false);
    setFailure('');
    setUrl('');
    setProtect(false);
    pending.current = false;
    void request<{ link: VisitorLink | null }>(path, 'GET', undefined, AbortSignal.any([lifecycle.signal, AbortSignal.timeout(8000)]))
      .then(result => {
        if (lifecycle.signal.aborted) return;
        setLink(result.link);
      }).catch(error => { if (!lifecycle.signal.aborted) setFailure(errorText(error)); })
      .finally(() => { if (!lifecycle.signal.aborted) setLoading(false); });
    return () => {
      lifecycle.abort();
      controller.current = null;
      clearPassphrase(passphraseInput.current);
    };
  }, [path, refresh, request]);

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
    const body = !link && protect ? { durationHours, passphrase: passphraseInput.current?.value ?? '' } : { durationHours };
    clearPassphrase(passphraseInput.current);
    try {
      const signal = AbortSignal.any([lifecycle.signal, AbortSignal.timeout(8000)]);
      if (link) {
        await request(`${path}/${encodeURIComponent(link.id)}`, 'DELETE', undefined, signal);
        if (lifecycle.signal.aborted) return;
        setLink(null);
        setUrl('');
        setNotice('Lien retiré.');
        setRefresh(value => value + 1);
      } else {
        const result = await request<{ link: VisitorLink; token: string }>(path, 'POST', body, signal);
        if (lifecycle.signal.aborted) return;
        const destination = new URL('/visiteur', window.location.origin);
        destination.hash = `visiteur=${result.token}`;
        setProtect(false);
        setLink(result.link);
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
    if (!url) return;
    try { await navigator.clipboard.writeText(url); setNotice('Lien visiteur copié.'); }
    catch { input.current?.focus(); input.current?.select(); }
  }

  return <section className="visitor-link-controls" aria-labelledby={heading}>
    <h3 id={heading}>Lien visiteur sans compte</h3>
    <p className="field-hint">Les personnes qui disposent du lien peuvent ouvrir ce tableau en lecture seule, sans se connecter.</p>
    {loading && <p className="field-hint" role="status">Chargement du lien visiteur…</p>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {!loading && link === undefined && <button type="button" className="text-button" onClick={() => setRefresh(value => value + 1)}>Actualiser le lien visiteur</button>}
    {!loading && link === null && <form className="visitor-link-setup" onSubmit={event => { event.preventDefault(); void change(); }}>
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
        <label>Durée du lien<select value={durationHours} disabled={busy} onChange={event => setDurationHours(Number(event.currentTarget.value) as typeof durationHours)}>
          <option value="1">1 heure</option><option value="24">24 heures</option><option value="168">7 jours</option>
        </select></label>
        <button type="submit" className="button button-secondary" disabled={busy}>Créer un lien visiteur</button>
      </div>
    </form>}
    {!loading && link && <>
      {link.protected && <p className="field-hint">Lien protégé par une phrase secrète. Pour changer de phrase, retirez ce lien puis créez-en un nouveau.</p>}
      <div className="visitor-link-actions"><p className="field-hint">Expire le {dateFormat.format(new Date(link.expiresAt))}.</p>
        <button type="button" className="button button-danger" disabled={busy} onClick={() => void change()}>Retirer le lien visiteur</button></div>
      {url && <div className="invitation-output"><label>Lien de lecture seule<input ref={input} readOnly value={url} onFocus={event => event.currentTarget.select()}/></label>
        <button type="button" className="button button-primary" onClick={() => void copy()}>Copier le lien visiteur</button></div>}
      {!url && <p className="field-hint">Utilisez l’adresse copiée lors de la création, ou retirez ce lien pour en créer un nouveau.</p>}
    </>}
    {notice && <p className="field-hint" role="status">{notice}</p>}
  </section>;
}
