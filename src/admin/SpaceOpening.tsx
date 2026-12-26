import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { spaceRequestsOpened } from '../account/SpaceRequestNotices';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from './shared';
import { locale, plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type JoinRequest = { userId: string; name: string; email: string; requestedAt: string };
type Opening = { installed: boolean; revision: number; listed: boolean; openEntry: boolean; requests: JoinRequest[] };
type Entry = 'closed' | 'ask' | 'free';

const entries: [Entry, string, string][] = [
  ['closed', t('Sur invitation seulement'), t('L’espace n’apparaît nulle part. Seul un lien d’invitation y fait entrer.')],
  ['ask', t('Visible, sur demande'), t('Toute personne qui a un compte Canevif ici voit le nom de l’espace, celui du propriétaire et le nombre de membres. Un responsable accepte chaque demande.')],
  ['free', t('Visible, entrée libre'), t('Toute personne qui a un compte Canevif ici le voit et y entre sans accord. Une personne retirée, refusée ou convertie en invité doit demander. L’entrée libre s’arrête à 150 membres.')],
];
const entryOf = ({ listed, openEntry }: Opening): Entry => openEntry ? 'free' : listed ? 'ask' : 'closed';
/** Ce que seul un lecteur d’écran entend. */
const more = (text: ReactNode) => <span className="sr-only">{text}</span>;
const moment = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });

/** Qui peut rejoindre l’espace sans invitation, et les demandes à trancher. Absent tant que l’option n’est pas installée. */
export default function SpaceOpening({ path, accountId, open, admitted }: { path: string; accountId: string; open: boolean; admitted: () => void }) {
  const { data: opening, failure, refresh } = useRead<Opening>(path, 'opening', accountId, open);
  const [draft, setDraft] = useState<{ entry: Entry; revision: number }>();
  const [notice, setNotice] = useState('');
  const action = useAction();
  const name = useId();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.addEventListener(spaceRequestsOpened, refresh);
    return () => window.removeEventListener(spaceRequestsOpened, refresh);
  }, [refresh]);
  if (failure && !opening) return failure.status === 404 ? null : <Feedback error={failure.message} refresh={refresh}/>;
  if (!opening?.installed) return null;
  const { revision, requests } = opening;
  const outdated = draft !== undefined && draft.revision !== revision;
  const shown = draft && !outdated ? draft.entry : entryOf(opening);
  const dirty = shown !== entryOf(opening);

  function done(message: string) {
    setNotice(message);
    setDraft(undefined);
    refresh();
    title.current?.focus({ preventScroll: true });
  }
  const decide = (person: JoinRequest, accept: boolean) => action.run(signal => accountRequest(accountId)(`${path}/${encodeURIComponent(person.userId)}`, signal, 'POST',
    { action: accept ? 'accept' : 'decline' }), () => {
    done(accept ? t('{name} est maintenant membre de l’espace.', { name: person.name }) : t('Demande de {name} refusée. La personne n’en est pas avertie.', { name: person.name }));
    if (accept) admitted();
  });

  return <SettingsBlock title={t('Rejoindre l’espace')} titleRef={title} className="admin-opening">
    <Feedback error={action.error || (failure?.message ?? '')} refresh={refresh}/>
    <p className={notice ? 'workspace-help' : 'sr-only'} role="status">{notice}</p>
    {requests.length > 0 && <>
      <h3>{plural(requests.length, '1 demande', '{count} demandes', { count: requests.length })}</h3>
      <ul aria-label={t('Demandes pour rejoindre l’espace')}>{requests.map(person => <li key={person.userId}>
        <div><strong><bdi>{person.name}</bdi></strong><small><bdi>{person.email}</bdi> · {moment.format(new Date(person.requestedAt))}</small></div>
        <span><button type="button" className="button button-secondary" disabled={action.busy} onClick={() => void decide(person, false)}>{rich('Refuser<more> la demande de {name}</more>', { name: person.name, more })}</button>
          <button type="button" className="button button-primary" disabled={action.busy} onClick={() => void decide(person, true)}>{rich('Accepter<more> la demande de {name}</more>', { name: person.name, more })}</button></span>
      </li>)}</ul>
      <p className="workspace-help">{t('Canevif ne vérifie pas les adresses. Assurez-vous de connaître la personne avant d’accepter.')}</p>
    </>}
    <form onSubmit={event => {
      event.preventDefault();
      if (!dirty) return;
      void action.run(signal => accountRequest(accountId)(path, signal, 'PUT', { listed: shown !== 'closed', openEntry: shown === 'free', expectedRevision: revision }),
        () => done(t('Réglage enregistré.'))).then(saved => { if (!saved) refresh(); });
    }}>
      <fieldset className="admin-invite-kind" disabled={action.busy}><legend>{t('Comment rejoindre cet espace')}</legend>
        {entries.map(([value, label, hint]) => <label key={value}><input type="radio" name={name} checked={shown === value}
          onChange={() => { setNotice(''); setDraft({ entry: value, revision }); }}/><span><strong>{label}</strong><small>{hint}</small></span></label>)}
      </fieldset>
      <p className="workspace-help">{t('Entrer donne le rôle de membre, sans aucun salon. Un membre peut créer des tableaux dans l’espace, ouvrir ceux que leur lien ouvre à tous les membres, et chercher les autres membres pour les inviter : il lit alors leur adresse.')}{shown === 'closed' && requests.length > 0 && <>{' '}{t('Fermer écarte les demandes en attente.')}</>}</p>
      {outdated && <p className="workspace-help" role="status">{t('Le réglage a changé. Vérifiez-le avant de le modifier de nouveau.')}</p>}
      <button type="submit" className="button button-primary workspace-fit" disabled={!dirty || action.busy}>{t('Enregistrer')}</button>
    </form>
  </SettingsBlock>;
}
