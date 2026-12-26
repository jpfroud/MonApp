import { useState } from 'react';
import { roleRights } from '../sharing/access';
import { errorText } from '../error-text';
import type { AccessNotices as Notices, AcceptedRequest, ApiRequest, ReceivedRequest } from '../model';
import { formatMoment } from './inbox-periods';
import { t } from '../i18n/text.ts';

const wishes = { viewer: t('voir'), commenter: t('commenter'), editor: t('modifier') };

const none: Notices = { received: [], accepted: [] };

/** Demandes d’accès dans la cloche : celles à trancher, et les siennes quand elles sont acceptées. Reste montée sans demande : la dernière réponse s’y annonce. */
export function AccessNotices({ notices = none, accountId, request, openBoard, changed }: {
  notices?: Notices; accountId: string; request: ApiRequest; openBoard: (boardId: string) => void; changed: () => void;
}) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  async function decide(item: ReceivedRequest, accept: boolean) {
    if (busy) return;
    setBusy(item.id);
    setError('');
    setStatus('');
    try {
      await request(`/boards/${encodeURIComponent(item.boardId)}/access-requests/${encodeURIComponent(item.id)}`, 'PATCH',
        accept ? { action: 'approve', role: item.requestedRole } : { action: 'dismiss' }, AbortSignal.timeout(8000), { 'X-Canevif-Account': accountId });
      setStatus(accept ? t('{name} a maintenant accès à « {boardName} ».', { name: item.requester.name, boardName: item.boardName }) : t('Demande refusée. La personne n’en est pas avertie.'));
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(''); changed(); }
  }

  return <>
    {error && <p className="form-error" role="alert">{error}</p>}
    <p className={status ? 'field-hint' : 'sr-only'} role="status">{status}</p>
    {notices.received.length > 0 && <section aria-labelledby="inbox-requests"><h3 id="inbox-requests" className="inbox-period">{t('Demandes d’accès')}</h3>
      <ul className="inbox-list">{notices.received.map(item => <li key={item.id} className="inbox-unread inbox-request">
        <div className="inbox-entry">
          <strong>{item.boardName}</strong>
          <span>{t('{name} ({email}) demande à {wishes} ce tableau', { name: item.requester.name, email: item.requester.email, wishes: wishes[item.requestedRole] })}</span>
          <time dateTime={item.createdAt}>{formatMoment(item.createdAt)}</time>
        </div>
        <div className="inbox-decision">
          <button type="button" className="button button-secondary" disabled={busy !== ''} onClick={() => void decide(item, false)}>{t('Refuser')}<span className="sr-only">{' '}{t('la demande de {name}', { name: item.requester.name })}</span></button>
          <button type="button" className="button button-primary" disabled={busy !== ''} onClick={() => void decide(item, true)}>{t('Accepter')}<span className="sr-only">{' '}{t('la demande de {name}', { name: item.requester.name })}</span></button>
        </div>
      </li>)}</ul></section>}
    {notices.accepted.length > 0 && <section aria-labelledby="inbox-accepted"><h3 id="inbox-accepted" className="inbox-period">{t('Accès accordés')}</h3>
      <ul className="inbox-list">{notices.accepted.map((item: AcceptedRequest) => <li key={item.id}>
        <button type="button" className="inbox-entry" onClick={() => openBoard(item.boardId)}>
          <strong>{item.boardName}</strong><span>{t('Votre demande est acceptée · {right}', { right: item.role === 'owner' ? t('Propriétaire') : roleRights[item.role] })}</span>
          <time dateTime={item.decidedAt}>{formatMoment(item.decidedAt)}</time>
        </button></li>)}</ul></section>}
  </>;
}
