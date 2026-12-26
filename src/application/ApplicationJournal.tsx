import { useState } from 'react';
import { Feedback, useRead, visitorDurationName } from '../admin/shared';
import { dateTime, Pages, root, visitorModes, type VisitorMode } from './shared';
import { locale, t } from '../i18n/text.ts';

type Changes = Partial<Record<'visitorMode' | 'visitorMaxHours' | 'visitorsUnderSso' | 'spaceCreation', [unknown, unknown]>>;
type Entry = { id: number; type: string; actorId: string; actorName: string | null; subjectId: string | null; subjectName: string | null; spaceId: string | null; spaceName: string | null;
  details: { changes?: Changes; retiredLinks?: number; count?: number } | null; createdAt: number };

const labels: Record<string, string> = {
  'application.administrator.added': t('Personne désignée pour administrer Canevif'), 'application.administrator.removed': t('Personne retirée de l’administration de Canevif'),
  'application.account.suspended': t('Compte suspendu'), 'application.account.reactivated': t('Compte réactivé'), 'application.sessions.ended': t('Sessions fermées'),
  'application.space.assigned': t('Espace confié'), 'application.space.created': t('Espace créé pour une autre personne'),
  'application.settings.changed': t('Réglage modifié'), 'application.settings.reset': t('Réglages rendus à leur état de départ'),
  'application.contract.repaired': t('Protections de la base remises en place'),
};
const settingNames: Record<keyof Changes, [string, (value: unknown) => string]> = {
  visitorMode: [t('Liens visiteurs'), value => visitorModes[value as VisitorMode].toLocaleLowerCase(locale)], visitorMaxHours: [t('Durée maximale'), value => visitorDurationName(Number(value))],
  visitorsUnderSso: [t('Visiteurs sous connexion obligatoire'), value => value ? t('permis') : t('fermés')], spaceCreation: [t('Création d’espaces'), value => value === 'everyone' ? t('tous') : t('administration générale')],
};
function sentence({ details, subjectId, subjectName, spaceId, spaceName }: Entry) {
  const changes = Object.entries(details?.changes ?? {}).flatMap(([key, [before, after]]) => {
    const setting = settingNames[key as keyof Changes];
    return setting ? [t('{name} : {before}, puis {after}', { name: setting[0], before: setting[1](before), after: setting[1](after) })] : [];
  });
  return [subjectId && (subjectName ?? t('Compte supprimé')), spaceId && t('« {name} »', { name: spaceName ?? t('Espace supprimé') }), ...changes, details?.retiredLinks && t('Liens retirés : {count}', { count: details.retiredLinks }), details?.count && t('Sessions : {count}', { count: details.count })]
    .filter(Boolean).join(' · ');
}

export default function ApplicationJournal({ accountId }: { accountId: string }) {
  const [page, setPage] = useState(0);
  const { data, failure, refresh } = useRead<Entry[]>(`${root}/audit?page=${page}`, 'events', accountId, true);
  return <>
    <Feedback error={failure?.message ?? ''} refresh={refresh}/>
    {!data && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
    {data && (data.length ? <ul className="application-list" aria-label={t('Gestes')}>{data.map(entry => <li key={entry.id}>
      <div><strong>{labels[entry.type] ?? entry.type}</strong><span>{sentence(entry)}</span>
        <small>{dateTime.format(new Date(entry.createdAt))} · {entry.actorId === 'exploitation' ? t('Exploitation, sur le serveur') : entry.actorName ?? t('Compte supprimé')}</small></div></li>)}</ul>
      : <p className="admin-empty">{t('Aucun geste pour le moment.')}</p>)}
    <Pages page={page} more={(data?.length ?? 0) >= 50} go={setPage}/>
  </>;
}
