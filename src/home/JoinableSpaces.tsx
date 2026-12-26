import { useState } from 'react';
import { accountRequest, Feedback, useAction, useRead } from '../admin/shared';
import { spaceInitial } from './home-data';
import { plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type JoinableSpace = { id: string; name: string; members: number; administrator: string; entry: 'join' | 'ask'; requested: boolean };
type Openings = { installed: boolean; spaces: JoinableSpace[] };
const path = '/api/organization-openings';

function JoinableRow({ space, accountId, refresh, answered }: { space: JoinableSpace; accountId: string; refresh: () => void; answered: (entered: boolean) => void }) {
  const { id, name, members, administrator, entry, requested } = space;
  const action = useAction();
  const enter = () => action.run(signal => accountRequest(accountId)<{ entered: boolean }>(`${path}/${encodeURIComponent(id)}`, signal, 'POST', { action: entry }),
    ({ entered }) => answered(entered)).then(done => { if (!done) refresh(); });
  return <li>
    <i aria-hidden="true">{spaceInitial(name)}</i>
    <div><h2><bdi>{name}</bdi></h2><p>{plural(members, '{members} membre', '{members} membres', { members })}{' '}{rich('· Propriétaire : {administrator}', { administrator: <bdi>{administrator}</bdi> })}</p>
      {requested && <p>{t('Demande envoyée, en attente de réponse.')}</p>}<Feedback error={action.error}/></div>
    <span>{!requested && <button type="button" className="button button-secondary" disabled={action.busy} aria-label={`${entry === 'join' ? t('Rejoindre') : t('Demander à rejoindre')} ${name}`}
      onClick={() => void enter()}>{action.busy ? t('Envoi…') : entry === 'join' ? t('Rejoindre') : t('Demander à rejoindre')}</button>}</span>
  </li>;
}

/** Les espaces que leurs responsables ont rendus visibles. Rien ne paraît tant qu’il n’y en a aucun. */
export default function JoinableSpaces({ accountId, changed }: { accountId: string; changed: () => void }) {
  const { data, failure, refresh } = useRead<Openings>(path, 'openings', accountId, true);
  const [notice, setNotice] = useState('');
  // Un serveur plus ancien ne connaît pas cette liste : la page reste comme avant.
  if (failure && failure.status !== 404 && !data) return <Feedback error={t('Les espaces à rejoindre sont indisponibles.')} refresh={refresh}/>;
  if (!data?.spaces.length && !notice) return null;
  return <section className="spaces-joinable" aria-labelledby="spaces-joinable-title">
    <h2 id="spaces-joinable-title">{t('Espaces à rejoindre')}</h2>
    {!!data?.spaces.length && <p className="field-hint">{t('Si vous demandez à rejoindre un espace, ses responsables voient votre nom et votre adresse. Entrer n’ouvre aucun tableau : on vous donne ensuite accès à des salons.')}</p>}
    <p className={notice ? 'field-hint' : 'sr-only'} role="status">{notice}</p>
    {!!data?.spaces.length && <ul className="spaces-list" aria-label={t('Espaces à rejoindre')}>{data.spaces.map(space => <JoinableRow key={space.id} space={space} accountId={accountId} refresh={refresh}
      answered={entered => {
        setNotice(entered ? t('Vous avez rejoint « {name} ».', { name: space.name }) : t('Demande envoyée à « {name} ».', { name: space.name }));
        refresh();
        if (entered) changed();
      }}/>)}</ul>}
  </section>;
}
