import { sealedName } from '../server/former-name.mjs';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ApiRequest, BoardObject } from './model';
import './version-preview-playback.css';
import { rich } from './i18n/rich';
import { locale, t } from './i18n/text.ts';

type Publication = { id: string; versionId?: string; name: string; parentOrigin: string; days: 1 | 7; createdAt: string; expiresAt: string; frameId?: string };
type BoardContext = { boardId: string; accountId: string; request: ApiRequest };
type VersionProps = BoardContext & { versionId: string; versionObjects: readonly BoardObject[]; live?: false };
type LiveProps = BoardContext & { live: true; versionId?: undefined; versionObjects?: undefined };
type PublishOptions = { origin: string; days: 1 | 7; frameId?: string };
type Attempt = { id: string; token: string; digest: string; parentOrigin: string; days: 1 | 7; frameId?: string };
const versionDomain = `${sealedName}-version-embed\0`;
const liveDomain = `${sealedName}-live-board-embed\0`;
const noVersionObjects: readonly BoardObject[] = [];

function parentOrigin(input: string) {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new Error(t('Saisissez une origine HTTPS comme https://docs.exemple.fr.')); }
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password || url.origin === location.origin) {
    throw new Error(t('Saisissez l’adresse HTTPS d’un autre site, sous la forme https://docs.exemple.fr.'));
  }
  return url.origin;
}

async function newAttempt({ origin, days, frameId }: PublishOptions, live: boolean): Promise<Attempt> {
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll('/', '_').replaceAll('+', '-').replace(/=+$/u, '');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode((live ? liveDomain : versionDomain) + token)));
  return { id: crypto.randomUUID(), token, digest: Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join(''),
    parentOrigin: origin, days, ...(frameId === undefined ? {} : { frameId }) };
}

/** Sous le tableau en direct, un lien vers sa page : il ne porte aucun droit, l’accès général décide seul de qui entre. */
function snippet(id: string, token: string, live: boolean, boardId: string) {
  const url = new URL(`/embed/${live ? 'live/' : ''}${encodeURIComponent(id)}`, location.origin);
  url.hash = new URLSearchParams({ publication: token }).toString();
  return `<iframe src="${url.href}" title="${t('Tableau Canevif')}" width="100%" height="480" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin"></iframe>${live ? `\n<p><a href="${boardAddress(boardId)}" rel="noreferrer">${t('Ouvrir le tableau dans Canevif')}</a></p>` : ''}`;
}

function boardAddress(boardId: string) {
  const url = new URL('/', location.origin);
  url.searchParams.set('board', boardId);
  return url.href;
}

function PublicationPanel({ boardId, accountId, versionId, versionObjects = noVersionObjects, request, active, live = false }:
  (VersionProps | LiveProps) & { active: boolean }) {
  const [publication, setPublication] = useState<Publication | null>();
  const [site, setSite] = useState('');
  const [days, setDays] = useState<1 | 7>(1);
  const [onlyFrame, setOnlyFrame] = useState(false);
  const [chosenFrameId, setChosenFrameId] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  const lifetime = useRef<AbortController | null>(null);
  const running = useRef(false);
  const attempt = useRef<Attempt | null>(null);
  const output = useRef<HTMLTextAreaElement>(null);
  const path = `/boards/${encodeURIComponent(boardId)}/${live ? 'live-embed' : 'version-embed'}`;
  const expiresAt = publication?.expiresAt;
  const frameChoices = useMemo(() => versionObjects.filter(object => object.type === 'frame' && object.w > 0 && object.h > 0)
    .map((frame, index) => ({ id: frame.id, label: frame.text?.trim() || t('Zone sans titre {number}', { number: index + 1 }) })), [versionObjects]);
  const selectedFrame = onlyFrame ? frameChoices.find(frame => frame.id === chosenFrameId) : undefined;
  const publishedFrame = publication?.frameId && publication.versionId === versionId
    ? frameChoices.find(frame => frame.id === publication.frameId) : undefined;

  const change = useCallback(async (action: 'read' | 'publish' | 'revoke', options?: PublishOptions | { id: string }) => {
    const controller = lifetime.current;
    if (!controller || controller.signal.aborted || running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    if (action !== 'read') setNotice('');
    const headers = { 'X-Canevif-Account': accountId };
    try {
      if (action === 'publish' && options && 'origin' in options) {
        if (attempt.current?.parentOrigin !== options.origin || attempt.current.days !== options.days ||
            attempt.current.frameId !== options.frameId) {
          attempt.current = await newAttempt(options, live);
        }
        const { token, ...body } = attempt.current;
        const { embed } = await request<{ embed: Publication }>(path, 'POST', live ? body : { ...body, versionId },
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), headers);
        if (controller.signal.aborted) return;
        if (embed.id !== body.id || embed.versionId !== versionId || embed.frameId !== body.frameId) {
          throw new Error(t('La publication n’a pas pu être confirmée.'));
        }
        setPublication(embed);
        setCode(snippet(embed.id, token, live, boardId));
        setNotice(t('Publication créée. Copiez le code d’intégration.'));
      } else {
        const removing = action === 'revoke' && options && 'id' in options;
        const { embed } = await request<{ embed: Publication | null }>(path, removing ? 'DELETE' : 'GET', removing ? { id: options.id } : undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), headers);
        if (controller.signal.aborted) return;
        setPublication(embed);
        if (removing) { setConfirm(undefined); attempt.current = null; setCode(''); setNotice(t('Publication retirée.')); }
        else setCode(embed && attempt.current?.id === embed.id && attempt.current.frameId === embed.frameId
          ? snippet(embed.id, attempt.current.token, live, boardId) : '');
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (action === 'publish' && failure instanceof Error && 'status' in failure && failure.status === 404) attempt.current = null;
        setError(failure instanceof TypeError ? t('Impossible de confirmer cette action. Réessayez.')
          : failure instanceof Error ? failure.message : t('La publication est indisponible.'));
      }
    } finally {
      if (!controller.signal.aborted) { running.current = false; setBusy(false); }
    }
  }, [accountId, boardId, live, path, request, versionId]);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    running.current = false;
    return () => controller.abort();
  }, [change]);

  useEffect(() => {
    if (!active) return;
    const refresh = () => void change('read');
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [active, change]);

  useEffect(() => {
    if (!active || !expiresAt) return;
    const delay = Math.max(0, Date.parse(expiresAt) - Date.now());
    const timer = window.setTimeout(() => void change('read'), delay);
    return () => window.clearTimeout(timer);
  }, [active, change, expiresAt]);

  useEffect(() => { if (code) output.current?.focus({ preventScroll: true }); }, [code]);

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (onlyFrame && !selectedFrame)) return;
    try { void change('publish', { origin: parentOrigin(site), days, frameId: selectedFrame?.id }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : t('Origine invalide.')); }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setNotice(t('Code d’intégration copié.'));
    } catch {
      output.current?.select();
      setNotice(t('Code sélectionné. Copiez-le avec le raccourci du navigateur.'));
    }
  }

  return <div className="version-replay-share-body version-embed-management">
    {publication === undefined ? (!error && <p role="status">{t('Chargement de la publication…')}</p>) : publication ? <>
      <p>{live ? rich('Le tableau en direct est publié pour {site}.', { site: <strong>{publication.parentOrigin}</strong> })
        : rich('La version « {name} » est publiée pour {site}.', { name: publication.name, site: <strong>{publication.parentOrigin}</strong> })}</p>
      {publication.frameId && <p className="field-hint">{publishedFrame
        ? t('Zone « {label} » et ses descendants rattachés.', { label: publishedFrame.label })
        : t('Une zone de la version et ses descendants rattachés.')}</p>}
      <p className="field-hint">{t('Expiration {date}.', { date: new Date(publication.expiresAt).toLocaleString(locale) })}</p>
      {live && <p className="field-hint">{t('Le code contient aussi un lien vers le tableau, sous le cadre. Il n’ouvre qu’aux personnes ayant accès, ou couvertes par « Accès général ».')}</p>}
      {code && <><label>{t('Code d’intégration')}<textarea ref={output} value={code} rows={4} readOnly/></label>
        <button type="button" className="button button-secondary" onClick={() => void copyCode()}>{t('Copier le code')}</button></>}
      {confirm === publication.id ? <div className="version-replay-confirm" role="group" aria-label={t('Confirmer le retrait de la publication')}>
        <p>{live ? t('Les intégrations déjà installées perdront l’accès au tableau en direct.') : t('Les intégrations déjà installées perdront l’accès à la version.')}</p>
        <button type="button" disabled={busy} className="button button-secondary" onClick={() => setConfirm(undefined)}>{t('Annuler')}</button>
        <button type="button" disabled={busy} className="button button-danger" onClick={() => void change('revoke', { id: publication.id })}>{t('Confirmer le retrait')}</button>
      </div> : <button type="button" disabled={busy} className="button button-secondary" onClick={() => setConfirm(publication.id)}>{t('Retirer la publication')}</button>}
    </> : <form className="stack-form" onSubmit={publish}>
      <p>{live ? t('Les éléments compatibles du tableau et leurs prochaines modifications seront visibles en lecture seule sur le site choisi. Les étapes masquées du plan le restent.') : onlyFrame
        ? t('La zone choisie et ses descendants rattachés seront accessibles sur le site choisi jusqu’au retrait ou à l’expiration, même si le plan les masque.')
        : t('Tout le contenu de cette version, y compris les zones omises du diaporama et les étapes masquées du plan, sera accessible sur le site choisi jusqu’au retrait ou à l’expiration.')}</p>
      {frameChoices.length > 0 && <label className="checkbox-field">
        <input type="checkbox" checked={onlyFrame} disabled={busy} onChange={event => setOnlyFrame(event.currentTarget.checked)}/>
        {t('Publier uniquement cette zone')}
      </label>}
      {onlyFrame && <label>{t('Zone de la version')}<select value={chosenFrameId} required disabled={busy}
        onChange={event => setChosenFrameId(event.currentTarget.value)}>
        <option value="">{t('Choisir une zone')}</option>
        {frameChoices.map(frame => <option key={frame.id} value={frame.id}>{frame.label}</option>)}
      </select></label>}
      <label>{t('Origine du site')}<input type="url" value={site} maxLength={200} required placeholder="https://docs.exemple.fr" disabled={busy} onChange={event => setSite(event.currentTarget.value)}/></label>
      <label>{t('Durée de publication')}<select value={days} disabled={busy} onChange={event => setDays(event.currentTarget.value === '1' ? 1 : 7)}>
        <option value="1">{t('1 jour')}</option><option value="7">{t('7 jours')}</option>
      </select></label>
      <button type="submit" className="button button-primary" disabled={busy || (onlyFrame && !selectedFrame)}>
        {live ? t('Publier le tableau en direct') : t('Créer la publication')}</button>
    </form>}
    {notice && <p className="field-hint" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error} <button type="button" disabled={busy} className="text-button" onClick={() => void change('read')}>{t('Actualiser')}</button></p>}
  </div>;
}

export function LiveBoardEmbedControls(props: BoardContext) {
  return <PublicationPanel {...props} live active/>;
}

export default function VersionEmbedControls(props: VersionProps) {
  const [visited, setVisited] = useState(false);
  const [active, setActive] = useState(false);
  return <details className="version-replay-sharing" onToggle={event => {
    const next = event.currentTarget.open;
    setActive(next);
    if (next) setVisited(true);
  }}>
    <summary>{t('Intégrer sur un site')}</summary>
    {visited && <PublicationPanel {...props} active={active}/>}
  </details>;
}
