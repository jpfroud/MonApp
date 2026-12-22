import { Star, Ellipsis } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { boardStatusLabels } from '../board-status';
import type { BoardSummary } from '../model';
import { Avatar } from '../ui';
import BoardPreview from './BoardPreview';
import { relativeDate } from './home-data';

/** Tuile d’un tableau : aperçu, titre, dernier auteur, date et emplacement. */
export default function BoardTile({ board, accountId, userName, coverUrl, place, role, badge, selected, disabled, favoriteBusy, menuOpen, open, toggleFavorite, toggleMenu, select }: {
  board: BoardSummary; accountId: string; userName: string; coverUrl?: string; place: string; role?: string; badge?: ReactNode;
  /** `undefined` hors du mode sélection. */
  selected?: boolean; disabled: boolean; favoriteBusy: boolean; menuOpen: boolean;
  open: (event: MouseEvent<HTMLButtonElement>) => void; toggleFavorite: () => void; toggleMenu: (trigger: HTMLButtonElement) => void; select: () => void;
}) {
  const created = board.createdAt === board.updatedAt;
  const editor = board.lastEditor ?? (created && board.ownerId === accountId ? { id: accountId, name: userName } : undefined);
  const self = editor?.id === accountId;
  const when = relativeDate(board.updatedAt);
  const verb = created ? 'Créé' : 'Modifié';
  return <>
    <button type="button" className="board-card" aria-pressed={selected} disabled={disabled} onClick={open}>
      <BoardPreview board={board} accountId={accountId} coverUrl={coverUrl}/>
      <span className="board-card-caption">
        <strong title={board.name}>{board.name}</strong>
        <span className="board-card-edited">{editor && <Avatar name={editor.name} small decorative/>}
          <span title={editor && !self ? `Dernière modification par ${editor.name}` : undefined}>
            {when && `${verb} ${when}`}{editor && <span className="board-card-author"> · {self ? 'Vous' : editor.name}</span>}</span></span>
        <span className="board-card-place">{place}{role && ` · ${role}`}</span>
        {(board.status || badge) && <span className="board-card-badges">
          {board.status && <span className="board-status" data-status={board.status}>{boardStatusLabels[board.status]}</span>}{badge}
        </span>}
      </span>
    </button>
    {selected !== undefined ? <label className="board-card-select">
      <input type="checkbox" aria-label={`Sélectionner « ${board.name} »`} checked={selected} disabled={disabled} onChange={select}/>
    </label> : <>
      <button type="button" className="board-tile-button board-favorite" title={board.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
        aria-label={`Favori « ${board.name} »`} aria-pressed={Boolean(board.favorite)} disabled={favoriteBusy} onClick={toggleFavorite}>
        <Star size={17} aria-hidden="true"/></button>
      <button type="button" className="board-tile-button board-card-menu-button" title="Actions du tableau" aria-label={`Actions de « ${board.name} »`}
        aria-haspopup="menu" aria-expanded={menuOpen} onClick={event => toggleMenu(event.currentTarget)}>
        <Ellipsis size={18} aria-hidden="true"/></button>
    </>}
  </>;
}
