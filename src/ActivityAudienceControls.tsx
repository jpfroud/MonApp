import { useCallback, useEffect, useRef, useState } from 'react';
import { AudienceHttpError, audienceLink, audienceRequest, isAudienceScope, normalizeAudienceCode } from './activity-audience';
import './audience-participation.css';
import { locale, t } from './i18n/text.ts';
import { rich } from './i18n/rich';

interface AudienceSummary { id: string; activityId: string; expiresAt: string }
interface ControlsProps { boardId: string; accountId: string; activeActivityId: string | null; organization: boolean }
interface AdvanceInvitation { id: string; expectedActivityId: string; activityId: string }

const audienceFailure = t('Les invitations sont momentanément indisponibles.');
const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

function summary(value: unknown): AudienceSummary | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || !('id' in value) || !isAudienceScope(value.id) ||
    !('activityId' in value) || !isAudienceScope(value.activityId) || !('expiresAt' in value) ||
    typeof value.expiresAt !== 'string' || !Number.isFinite(Date.parse(value.expiresAt))) throw new Error(audienceFailure);
  return { id: value.id, activityId: value.activityId, expiresAt: value.expiresAt };
}

function AudienceQr({ link }: { link: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  useEffect(() => {
    let active = true;
    void import('uqr').then(({ encode }) => {
      if (!active) return;
      const image = canvas.current;
      const context = image?.getContext('2d');
      if (!image || !context) throw new Error(t('Canvas indisponible'));
      const { data } = encode(link, { ecc: 'M', border: 0 });
      const quietZone = 4;
      const scale = 5;
      const size = (data.length + 2 * quietZone) * scale;
      image.width = size;
      image.height = size;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, size, size);
      context.fillStyle = '#102a31';
      data.forEach((row, y) => row.forEach((dark, x) => {
        if (dark) context.fillRect((x + quietZone) * scale, (y + quietZone) * scale, scale, scale);
      }));
      setStatus('ready');
    }).catch(() => { if (active) setStatus('unavailable'); });
    return () => { active = false; };
  }, [link]);

  return <>
    <canvas className="audience-qr" ref={canvas} hidden={status !== 'ready'} role="img" aria-label={t('Code QR de participation')}/>
    {status === 'unavailable' && <p className="workshop-muted">{t('Le code QR est indisponible. Le lien et le code restent utilisables.')}</p>}
  </>;
}

function InvitationDetails({ code }: { code: string }) {
  const codeInput = useRef<HTMLInputElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState('');
  const link = audienceLink(code);

  async function copy(value: string, input: HTMLInputElement | null, message: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(message);
    } catch {
      input?.focus();
      input?.select();
      setNotice(t('Copiez le texte sélectionné.'));
    }
  }

  return <div className="audience-invitation-details">
    <div className="audience-copy-row">
      <label>{t('Code de participation')}<input ref={codeInput} className="audience-code" readOnly value={code} onFocus={event => event.currentTarget.select()}/></label>
      <button type="button" className="button button-secondary" onClick={() => void copy(code, codeInput.current, t('Code de participation copié.'))}>{t('Copier le code')}</button>
    </div>
    <div className="audience-copy-row">
      <label>{t('Lien de participation')}<input ref={linkInput} readOnly value={link} onFocus={event => event.currentTarget.select()}/></label>
      <button type="button" className="button button-secondary" onClick={() => void copy(link, linkInput.current, t('Lien de participation copié.'))}>{t('Copier le lien')}</button>
    </div>
    <AudienceQr link={link}/>
    {notice && <p className="workshop-muted" role="status">{notice}</p>}
  </div>;
}

function AudienceControls({ boardId, accountId, activeActivityId, organization }: ControlsProps) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [available, setAvailable] = useState(true);
  const [audience, setAudience] = useState<AudienceSummary | null>();
  const [issued, setIssued] = useState<{ id: string; code: string } | null>(null);
  const [lifetimeMinutes, setLifetimeMinutes] = useState(30);
  const [busy, setBusy] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [confirmAdvance, setConfirmAdvance] = useState<AdvanceInvitation | null>(null);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const pending = useRef<AbortController | null>(null);
  const checking = useRef(false);
  const expiryChecked = useRef<string | null>(null);
  const active = useRef(false);
  const removeButton = useRef<HTMLButtonElement>(null);
  const advanceButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const disclosure = useRef<HTMLElement>(null);
  const path = '/api/boards/' + encodeURIComponent(boardId) + '/activities/audience';
  const inviteCode = open && !busy && audience?.activityId === activeActivityId && issued?.id === audience?.id ? issued?.code : null;
  const advancing = confirmAdvance && audience?.id === confirmAdvance.id && audience.activityId === confirmAdvance.expectedActivityId
    && activeActivityId === confirmAdvance.activityId;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      pending.current?.abort();
      pending.current = null;
    };
  }, []);

  const submit = useCallback(async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: object, background = false) => {
    if (!active.current || (pending.current && (background || !checking.current))) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    checking.current = background;
    if (!background) {
      setBusy(true);
      setFailure('');
      setNotice('');
      setConfirmRemoval(false);
      setConfirmAdvance(null);
    }
    if (method === 'POST' || method === 'DELETE') setIssued(null);
    try {
      const result = await audienceRequest<{ audience: unknown; code?: unknown }>(path, {
        method, body, headers: { 'X-Canevif-Account': accountId }, signal: controller.signal, fallback: audienceFailure,
      });
      if (controller.signal.aborted) return;
      const invitation = summary(result.audience);
      if (method === 'POST') {
        const code = normalizeAudienceCode(result.code);
        if (!invitation || !code) throw new Error(audienceFailure);
        setIssued({ id: invitation.id, code });
      } else {
        setIssued(previous => previous?.id === invitation?.id ? previous : null);
      }
      setAudience(invitation);
      setAvailable(true);
      setFailure('');
      if (method === 'DELETE') {
        setNotice(invitation ? t('L’invitation du tableau a changé.') : t('Invitation retirée.'));
        disclosure.current?.focus();
      }
      if (method === 'PUT') {
        setNotice(t('L’invitation donne accès à la nouvelle activité.'));
        disclosure.current?.focus();
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const blocked = organization && error instanceof AudienceHttpError && error.status === 404;
      setFailure(blocked ? '' : error instanceof AudienceHttpError ? error.message : audienceFailure);
      setAudience(blocked ? null : undefined);
      setAvailable(!blocked);
      setIssued(null);
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) {
        setLoaded(true);
        setBusy(false);
      }
    }
  }, [path, accountId, organization]);

  useEffect(() => {
    if (!open) return;
    function refreshOnReturn() {
      if (!document.hidden) void submit('GET');
    }
    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    const timer = organization ? window.setInterval(() => { if (!document.hidden) void submit('GET', undefined, true); }, 4500) : undefined;
    return () => {
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('visibilitychange', refreshOnReturn);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [open, organization, submit]);

  useEffect(() => {
    if (!audience || expiryChecked.current === audience.id) return;
    const timer = window.setTimeout(() => {
      expiryChecked.current = audience.id;
      setIssued(null);
      void submit('GET');
    }, Math.max(0, Date.parse(audience.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [audience, submit]);

  return <details className="activity-audience-controls" onToggle={event => {
    const expanded = event.currentTarget.open;
    setOpen(expanded);
    if (expanded) void submit('GET');
    if (!expanded) { setConfirmRemoval(false); setConfirmAdvance(null); }
  }}>
    <summary ref={disclosure}>{t('Participation sans compte')}</summary>
    {open && <div className="activity-audience-body">
      {failure && <p className="workshop-error" role="alert">{failure}</p>}
      {notice && <p className="workshop-muted" role="status">{notice}</p>}
      {audience === undefined && (busy || !loaded ? <p className="workshop-muted" role="status">{t('Chargement de l’invitation…')}</p> :
        <button type="button" className="workshop-text-button" onClick={() => void submit('GET')}>{t('Actualiser l’invitation')}</button>)}
      {audience === null && !available && <p className="workshop-muted" role="status">{t('La politique, la classification ou les réglages SSO ne permettent pas d’inviter ici.')}</p>}
      {audience === null && available && (activeActivityId ? <form className="audience-copy-row" onSubmit={event => {
        event.preventDefault();
        void submit('POST', { activityId: activeActivityId, lifetimeMinutes });
      }}>
        <label>{t('Durée de l’invitation')}<select value={lifetimeMinutes} disabled={busy} onChange={event => setLifetimeMinutes(Number(event.currentTarget.value))}>
          <option value={5}>{t('5 minutes')}</option><option value={15}>{t('15 minutes')}</option><option value={30}>{t('30 minutes')}</option><option value={60}>{t('1 heure')}</option>
        </select></label>
        <button className="button button-secondary" type="submit" disabled={busy}>{t('Créer une invitation')}</button>
      </form> : <p className="workshop-muted">{t('Ouvrez une activité pour inviter des participants sans compte.')}</p>)}
      {audience && <>
        <p className="workshop-muted">{rich('Expiration de l’invitation {date}', { date: <time dateTime={audience.expiresAt}>{dateFormat.format(new Date(audience.expiresAt))}</time> })}</p>
        {busy ? <p className="workshop-muted" role="status">{t('Vérification de l’invitation…')}</p> : inviteCode ? <InvitationDetails key={audience.id} code={inviteCode}/> : <p className="workshop-muted">
          {audience.activityId === activeActivityId ? t('Le code de participation est affiché à sa création.') : t('Ce lien concerne une activité clôturée.')}
        </p>}
        {activeActivityId && audience.activityId !== activeActivityId && (advancing ?
          <div className="audience-revoke-confirm" role="group" aria-label={t('Confirmation du passage')}>
            <p>{t('Le même code et les sessions déjà ouvertes donneront accès à la nouvelle activité. L’échéance reste inchangée.')}</p>
            <button ref={confirmButton} className="button button-primary" type="button" disabled={busy}
              onClick={() => void submit('PUT', confirmAdvance)}>{t('Confirmer le passage')}</button>
            <button className="workshop-text-button" type="button" onClick={() => {
              setConfirmAdvance(null);
              requestAnimationFrame(() => advanceButton.current?.focus());
            }}>{t('Annuler le passage')}</button>
          </div> : <button ref={advanceButton} className="button button-secondary" type="button" disabled={busy} onClick={() => {
            setConfirmRemoval(false);
            setConfirmAdvance({ id: audience.id, expectedActivityId: audience.activityId, activityId: activeActivityId });
            requestAnimationFrame(() => confirmButton.current?.focus());
          }}>{t('Partager l’activité suivante')}</button>)}
        {confirmRemoval ? <div className="audience-revoke-confirm" role="group" aria-label={t('Confirmation du retrait')}>
          <p>{t('Le retrait met fin à l’accès des participants sans compte.')}</p>
          <button ref={confirmButton} className="button button-danger" type="button" disabled={busy} onClick={() => void submit('DELETE', { id: audience.id })}>{t('Confirmer le retrait')}</button>
          <button className="workshop-text-button" type="button" onClick={() => {
            setConfirmRemoval(false);
            requestAnimationFrame(() => removeButton.current?.focus());
          }}>{t('Annuler')}</button>
        </div> : <button ref={removeButton} className="workshop-text-button" type="button" disabled={busy} onClick={() => {
          setConfirmAdvance(null);
          setConfirmRemoval(true);
          requestAnimationFrame(() => confirmButton.current?.focus());
        }}>{t('Retirer l’invitation')}</button>}
      </>}
    </div>}
  </details>;
}

export default function ActivityAudienceControls(props: ControlsProps) {
  return <AudienceControls key={props.boardId + ':' + props.accountId + ':' + props.organization} {...props}/>;
}
