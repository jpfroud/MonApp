import { useEffect, useState } from 'react';
import type { RoomRecord } from '../home/home-data';
import { organizationsPath, request } from '../home/workspace-api';
import type { BoardSummary, Member } from '../model';
import { locale, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

const day = new Intl.DateTimeFormat(locale, { dateStyle: 'long' });
const moment = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
type Place = { space?: string; room?: string };

/** Volet « Informations » du menu du titre : l’essentiel, relu à l’ouverture, sans ouvrir de fenêtre. */
export default function BoardInformation({ board, accountId }: { board: BoardSummary; accountId: string }) {
  const [read, setRead] = useState<{ board: BoardSummary; members: Member[] }>();
  const [place, setPlace] = useState<Place>();
  const { id, organizationId, spaceId } = board;

  useEffect(() => {
    const reading = new AbortController();
    const get = <T,>(path: string) => request<T>(path, reading.signal, 'GET', undefined, { 'X-Canevif-Account': accountId });
    get<{ board: BoardSummary; members: Member[] }>(`/api/boards/${encodeURIComponent(id)}?metadata=1`).then(setRead, () => undefined);
    // Un invité ne lit pas toujours le nom de l’espace : l’emplacement reste alors sans nom.
    if (organizationId) void Promise.allSettled([
      get<{ organizations: { id: string; name: string }[] }>(organizationsPath),
      get<{ spaces: RoomRecord[] }>(`${organizationsPath}/${encodeURIComponent(organizationId)}/spaces`),
    ]).then(([spaces, rooms]) => {
      if (reading.signal.aborted) return;
      setPlace({ space: spaces.status === 'fulfilled' ? spaces.value.organizations?.find(item => item.id === organizationId)?.name : undefined,
        room: rooms.status === 'fulfilled' ? rooms.value.spaces?.find(item => item.id === spaceId)?.name : undefined });
    });
    return () => reading.abort();
  }, [accountId, id, organizationId, spaceId]);

  const { createdAt, updatedAt, ownerId, lastEditor } = read?.board ?? board;
  const owner = read?.members.find(member => member.userId === ownerId)?.name;
  const location = !organizationId ? t('Tableau personnel') : place && ([place.space, place.room].filter(Boolean).join(' › ') || t('Un espace partagé'));
  const updated = <time dateTime={updatedAt}>{moment.format(new Date(updatedAt))}</time>;
  return <dl className="board-menu__facts">
    <div><dt>{t('Propriétaire')}</dt><dd>{owner ?? '…'}</dd></div>
    <div><dt>{t('Créé le')}</dt><dd><time dateTime={createdAt}>{day.format(new Date(createdAt))}</time></dd></div>
    <div><dt>{t('Modifié le')}</dt><dd>{lastEditor ? rich('{date} par {name}', { date: updated, name: lastEditor.name }) : updated}</dd></div>
    <div><dt>{t('Emplacement')}</dt><dd>{location ?? '…'}</dd></div>
  </dl>;
}
