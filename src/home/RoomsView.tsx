import { DoorOpen, Lock, Star } from 'lucide-react';
import type { BoardSummary } from '../model';
import BoardPreview from './BoardPreview';
import { countBoards, roomRoleLabels, type Room } from './home-data';
import { roomTone } from './HomeSidebar';
import { t } from '../i18n/text.ts';

export function RoomGrid({ rooms, boards, accountId, coverUrl, open, toggleFavorite }: {
  rooms: readonly Room[]; boards: readonly BoardSummary[]; accountId: string; coverUrl: (board: BoardSummary) => string | undefined; open: (room: Room) => void; toggleFavorite: (room: Room) => void;
}) {
  return <ul className="room-grid" aria-label={t('Salons')}>{rooms.map(room => {
    const inside = boards.filter(board => board.spaceId === room.id);
    return <li key={room.id}><button type="button" className="room-card" aria-label={room.name} onClick={() => open(room)}>
      <span className="room-card-boards" data-tone={roomTone(room.id)} data-count={Math.min(inside.length, 3)} aria-hidden="true">
        {inside.length ? inside.slice(0, 3).map(board => <BoardPreview key={board.id} board={board} accountId={accountId} coverUrl={coverUrl(board)}/>)
          : <DoorOpen size={28}/>}
      </span>
      <span className="room-card-caption"><strong title={room.name} dir="auto">{room.name}</strong>
        {room.description && <span title={room.description}>{room.description}</span>}
        <span>{(room.role || inside.length > 0) && `${countBoards(inside.length)} · `}{room.organizationName}</span>
        <span className="room-card-role"><Lock size={13} aria-hidden="true"/> {t('Privé · {role}', { role: room.role ? roomRoleLabels[room.role] : t('Gestion') })}</span></span>
    </button>
      {room.favorite !== undefined && <button type="button" className="board-tile-button board-favorite" title={room.favorite ? t('Retirer des favoris') : t('Ajouter aux favoris')}
        aria-label={t('Favori « {name} »', { name: room.name })} aria-pressed={room.favorite} onClick={() => toggleFavorite(room)}><Star size={17} aria-hidden="true"/></button>}
    </li>;
  })}</ul>;
}
