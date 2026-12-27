import { useId, useState } from 'react';
import { adminHref } from '../admin/admin-place';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from '../admin/shared';
import { dateTime, ListSearch, more, Pages, root, useListPath, usePanel, visitorModes, type Installation, type Settings, type VisitorMode } from './shared';
import { locale, plural, serverText, t, type ServerPhrase } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type Person = { id: string; name: string; email: string };
type Space = { id: string; name: string; members: number; boards: number; visitors: VisitorMode; owner: Person | null; state: 'active' | 'owner-suspended' | 'orphan' };
type SpaceDetails = { id: string; name: string; owner: Person; assignable: boolean; assignableFrom?: number; members: (Person & { role: string; obstacle: string | null; obstaclePhrase?: ServerPhrase })[] };

/** Confier un espace dont le propriétaire est parti. Le serveur refuse tant que son compte est actif. */
function Assignment({ space, accountId, done, cancel }: { space: Space; accountId: string; done: (message: string) => void; cancel: () => void }) {
  const { data, failure, refresh } = useRead<SpaceDetails>(`${root}/spaces/${encodeURIComponent(space.id)}`, 'space', accountId, true);
  const { title, leave } = usePanel();
  const [heir, setHeir] = useState('');
  const action = useAction();
  const choices = data?.members.filter(({ id }) => id !== accountId) ?? [];
  const chosen = choices.find(({ id }) => id === heir);
  return <SettingsBlock title={t('Confier «\u00a0{name}\u00a0»', { name: space.name })} titleRef={title} className="application-panel">
    <Feedback error={action.error || (failure?.message ?? '')} refresh={refresh}/>
    {!data && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
    {data && <form className="workspace-details-content" onSubmit={event => {
      event.preventDefault();
      if (chosen) void action.run(signal => accountRequest(accountId)(`${root}/spaces/${encodeURIComponent(space.id)}/owner`, signal, 'PUT', { from: data.owner.id, to: chosen.id }),
        () => done(t('«\u00a0{space}\u00a0» est confié à {name}.', { space: space.name, name: chosen.name })));
    }}>
      <p className="workspace-help">{rich('Propriétaire actuel : {name} ({email}).', { name: <strong>{data.owner.name}</strong>, email: data.owner.email })}</p>
      {!data.assignable ? <p className="workspace-help" role="status">{data.assignableFrom
        ? t('Son compte est suspendu depuis moins de sept jours. L’espace pourra être confié à partir du {value}. En cas d’urgence, la personne qui exploite Canevif peut le faire sur le serveur.', { value: dateTime.format(new Date(data.assignableFrom)) })
        : t('Son compte est actif : cette personne cède elle-même son espace, depuis «\u00a0Administration › Membres\u00a0». Si elle est partie, suspendez d’abord son compte.')}</p>
        : <>
          <label>{t('Nouveau propriétaire')}<select value={heir} disabled={action.busy} onChange={event => setHeir(event.currentTarget.value)}>
            <option value="">{t('Choisir un membre')}</option>
            {choices.map(({ id, name, email, obstacle, obstaclePhrase }) => <option key={id} value={id} disabled={Boolean(obstacle)}>{obstacle ? t('{name} ({email}) : {reason}', { name, email, reason: serverText({ message: obstacle, phrase: obstaclePhrase }) ?? obstacle }) : t('{name} ({email})', { name, email })}</option>)}</select></label>
          <p className="workspace-help">{t('La personne choisie administrera l’espace. L’ancien propriétaire en reste membre et garde ses tableaux. Vous ne pouvez pas vous choisir : ce rôle ne donne accès à aucun contenu.')}</p>
        </>}
      <div className="button-row"><button type="button" className="button button-secondary" disabled={action.busy} onClick={() => { cancel(); leave(); }}>{t('Fermer')}</button>
        {data.assignable && <button type="submit" className="button button-primary" disabled={!chosen || action.busy}>{t('Confier l’espace')}</button>}</div>
    </form>}
  </SettingsBlock>;
}

function Creation({ accountId, done, cancel }: { accountId: string; done: (message: string) => void; cancel: () => void }) {
  const [name, setName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const action = useAction();
  return <SettingsBlock title={t('Créer un espace pour quelqu’un')} className="application-panel">
    <Feedback error={action.error}/>
    <form className="workspace-details-content" onSubmit={event => {
      event.preventDefault();
      void action.run(signal => accountRequest(accountId)(`${root}/spaces`, signal, 'POST', { name, ownerEmail }), () => done(t('«\u00a0{name}\u00a0» est créé.', { name: name.trim() })));
    }}>
      <div className="workspace-form"><label>{t('Nom de l’espace')}<input value={name} maxLength={120} required autoFocus disabled={action.busy} onChange={event => setName(event.currentTarget.value)}/></label>
        <label>{t('Adresse du propriétaire')}<input type="email" value={ownerEmail} maxLength={254} required disabled={action.busy} onChange={event => setOwnerEmail(event.currentTarget.value)}/></label></div>
      <p className="workspace-help">{t('Cette personne a déjà un compte. Elle seule entre dans l’espace, et y invite les autres.')}</p>
      <div className="button-row"><button type="button" className="button button-secondary" disabled={action.busy} onClick={cancel}>{t('Annuler')}</button>
        <button type="submit" className="button button-primary" disabled={action.busy}>{t('Créer l’espace')}</button></div>
    </form>
  </SettingsBlock>;
}

export default function ApplicationSpaces({ installation, accountId, written }: { installation: Installation; accountId: string; written: () => void }) {
  const { settings } = installation;
  const list = useListPath('spaces');
  const { data, failure, refresh } = useRead<Space[]>(list.path, 'spaces', accountId, true);
  const [panel, setPanel] = useState<Space | 'creation' | null>(null);
  const [notice, setNotice] = useState('');
  const action = useAction();
  const creation = useId();
  const done = (message: string) => { setPanel(null); setNotice(message); refresh(); written(); };
  return <>
    <SettingsBlock title={t('Qui peut créer un espace')}>
      <Feedback error={action.error}/>
      <div className="workspace-form"><label htmlFor={creation}>{t('Création d’espaces')}<select id={creation} value={settings.spaceCreation} disabled={action.busy} onChange={event => {
        const spaceCreation = event.currentTarget.value;
        const { revision, ...rest } = settings;
        void action.run(signal => accountRequest(accountId)(`${root}/settings`, signal, 'PUT', { ...rest, spaceCreation, expectedRevision: revision }), () => setNotice(t('Réglage enregistré.'))).then(written);
      }}><option value="everyone">{t('Toute personne qui a un compte')}</option><option value="administrators">{t('Les personnes qui administrent Canevif')}</option></select></label></div>
      <p className="workspace-help">{t('Les espaces déjà créés ne changent pas.')}</p>
    </SettingsBlock>
    <ListSearch label={t('Chercher un espace ou un propriétaire')} value={list.text} change={list.setText}>
      <button type="button" className="button button-primary" onClick={() => { setNotice(''); setPanel('creation'); }}>{t('Créer un espace')}</button></ListSearch>
    <p className={notice ? 'workspace-help' : 'sr-only'} role="status">{notice}</p>
    {panel === 'creation' ? <Creation accountId={accountId} done={done} cancel={() => setPanel(null)}/>
      : panel && <Assignment key={panel.id} space={panel} accountId={accountId} done={done} cancel={() => setPanel(null)}/>}
    <Feedback error={failure?.message ?? ''} refresh={refresh}/>
    {!data && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
    {data && (data.length ? <ul className="application-list" aria-label={t('Espaces')}>{data.map(space => <li key={space.id}>
      <div><strong>{space.name}</strong>{space.state !== 'active' && <span className="admin-status" data-suspended>{space.state === 'orphan' ? t('Sans propriétaire') : t('Propriétaire suspendu')}</span>}
        <span>{space.owner ? `${space.owner.name} · ${space.owner.email}` : t('Aucun propriétaire')}</span>
        <small>{plural(space.members, '{count} membre', '{count} membres', { count: space.members })} · {plural(space.boards, '{count} tableau', '{count} tableaux', { count: space.boards })}
          {' · '}{t('Visiteurs : {value}', { value: visitorModes[space.visitors].toLocaleLowerCase(locale) })}</small></div>
      <div className="button-row">{space.owner?.id === accountId
        ? <a className="button button-secondary" href={adminHref(space.id, 'partage')}>{rich('Régler les visiteurs<more> de {name}</more>', { name: space.name, more })}</a>
        : space.state !== 'orphan' && <button type="button" className="button button-secondary" onClick={() => { setNotice(''); setPanel(space); }}>{rich('Confier<more> {name}</more>', { name: space.name, more })}</button>}</div>
    </li>)}</ul> : <p className="admin-empty">{t('Aucun espace ne correspond.')}</p>)}
    <Pages page={list.page} more={(data?.length ?? 0) >= 50} go={list.setPage}/>
  </>;
}
