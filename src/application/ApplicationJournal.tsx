import { useState } from 'react';
import { Feedback, useRead, visitorDurationName } from '../admin/shared';
import { dateTime, Pages, root, visitorModes, type VisitorMode } from './shared';

type Changes = Partial<Record<'visitorMode' | 'visitorMaxHours' | 'visitorsUnderSso' | 'spaceCreation', [unknown, unknown]>>;
type Entry = { id: number; type: string; actorId: string; actorName: string | null; subjectId: string | null; subjectName: string | null; spaceId: string | null; spaceName: string | null;
  details: { changes?: Changes; retiredLinks?: number; count?: number } | null; createdAt: number };

const labels: Record<string, string> = {
  'application.administrator.added': 'Personne désignée pour administrer Canevif', 'application.administrator.removed': 'Personne retirée de l’administration de Canevif',
  'application.account.suspended': 'Compte suspendu', 'application.account.reactivated': 'Compte réactivé', 'application.sessions.ended': 'Sessions fermées',
  'application.space.assigned': 'Espace confié', 'application.space.created': 'Espace créé pour une autre personne',
  'application.settings.changed': 'Réglage modifié', 'application.settings.reset': 'Réglages rendus à leur état de départ',
  'application.contract.repaired': 'Protections de la base remises en place',
};
const settingNames: Record<keyof Changes, [string, (value: unknown) => string]> = {
  visitorMode: ['Liens visiteurs', value => visitorModes[value as VisitorMode].toLocaleLowerCase('fr')], visitorMaxHours: ['Durée maximale', value => visitorDurationName(Number(value))],
  visitorsUnderSso: ['Visiteurs sous connexion obligatoire', value => value ? 'permis' : 'fermés'], spaceCreation: ['Création d’espaces', value => value === 'everyone' ? 'tous' : 'administration générale'],
};
function sentence({ details, subjectId, subjectName, spaceId, spaceName }: Entry) {
  const changes = Object.entries(details?.changes ?? {}).flatMap(([key, [before, after]]) => {
    const setting = settingNames[key as keyof Changes];
    return setting ? [`${setting[0]} : ${setting[1](before)}, puis ${setting[1](after)}`] : [];
  });
  return [subjectId && (subjectName ?? 'Compte supprimé'), spaceId && `« ${spaceName ?? 'Espace supprimé'} »`, ...changes, details?.retiredLinks && `Liens retirés : ${details.retiredLinks}`, details?.count && `Sessions : ${details.count}`]
    .filter(Boolean).join(' · ');
}

export default function ApplicationJournal({ accountId }: { accountId: string }) {
  const [page, setPage] = useState(0);
  const { data, failure, refresh } = useRead<Entry[]>(`${root}/audit?page=${page}`, 'events', accountId, true);
  return <>
    <Feedback error={failure?.message ?? ''} refresh={refresh}/>
    {!data && !failure && <p className="workspace-help" role="status">Chargement…</p>}
    {data && (data.length ? <ul className="application-list" aria-label="Gestes">{data.map(entry => <li key={entry.id}>
      <div><strong>{labels[entry.type] ?? entry.type}</strong><span>{sentence(entry)}</span>
        <small>{dateTime.format(new Date(entry.createdAt))} · {entry.actorId === 'exploitation' ? 'Exploitation, sur le serveur' : entry.actorName ?? 'Compte supprimé'}</small></div></li>)}</ul>
      : <p className="admin-empty">Aucun geste pour le moment.</p>)}
    <Pages page={page} more={(data?.length ?? 0) >= 50} go={setPage}/>
  </>;
}
