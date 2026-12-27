import { Star, Ellipsis } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { boardStatusLabels } from '../board-status';
import type { BoardSummary } from '../model';
import { Avatar } from '../ui';
import BoardPreview from './BoardPreview';
import { relativeDate } from './home-data';
import { t } from '../i18n/text.ts';

/** L’avatar dit qui a modifié le tableau, au survol comme au clic, sans l’ouvrir. */
function EditorAvatar({ name, self, detail, page }: { name: string; self: boolean; detail: string; page?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);
  return <span ref={root} className="board-card-person" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); }
  }}>
    <button type="button" aria-label={t('Dernière modification par {name}', { name })} aria-expanded={open} title={open ? undefined : name} onClick={() => setOpen(value => !value)}><Avatar name={name} small decorative/></button>
    {open && <span className="board-card-person-details"><Avatar name={name} decorative/><span><span role="status"><strong>{name}{self && ` ${t('(vous)')}`}</strong><span>{detail}</span></span>
      {/* Safari ne donne pas le focus à un lien cliqué : sans cela, la bulle se fermerait avant le clic. */}
      {page && <a href={page} onMouseDown={event => event.preventDefault()}>{self ? t('Voir vos tableaux') : t('Voir ses tableaux')}</a>}</span></span>}
  </span>;
}

/** Tuile d’un tableau : aperçu, titre, dernier auteur, date et emplacement. */
export default function BoardTile({ board, accountId, userName, coverUrl, place, role, badge, selected, disabled, favoriteBusy, menuOpen, open, toggleFavorite, toggleMenu, select, personPage }: {
  board: BoardSummary; accountId: string; userName: string; coverUrl?: string; place: string; role?: string; badge?: ReactNode;
  /** `undefined` hors du mode sélection. */
  selected?: boolean; disabled: boolean; favoriteBusy: boolean; menuOpen: boolean;
  open: (event: MouseEvent<HTMLButtonElement>) => void; toggleFavorite: () => void; toggleMenu: (trigger: HTMLButtonElement) => void; select: () => void;
  /** Adresse de la page d’une personne ; absente si le serveur ne la connaît pas. */
  personPage?: (personId: string) => string;
}) {
  const created = board.createdAt === board.updatedAt;
  const editor = board.lastEditor ?? (created && board.ownerId === accountId ? { id: accountId, name: userName } : undefined);
  const self = editor?.id === accountId;
  const when = relativeDate(board.updatedAt);
  const verb = created ? t('Créé') : t('Modifié');
  return <>
    <button type="button" className="board-card" aria-pressed={selected} disabled={disabled} onClick={open}>
      <BoardPreview board={board} accountId={accountId} coverUrl={coverUrl}/>
      <span className="board-card-caption">
        <strong title={board.name} dir="auto">{board.name}</strong>
        <span className="board-card-edited">{editor && <i className="board-card-person-place"/>}
          <span title={editor && !self ? t('Dernière modification par {name}', { name: editor.name }) : undefined}>
            {when && `${verb} ${when}`}{editor && <span className="board-card-author"> · {self ? t('Vous') : editor.name}</span>}</span></span>
        <span className="board-card-place">{place}{role && ` · ${role}`}</span>
        {(board.status || badge) && <span className="board-card-badges">
          {board.status && <span className="board-status" data-status={board.status}>{boardStatusLabels[board.status]}</span>}{badge}
        </span>}
      </span>
    </button>
    {editor && <EditorAvatar name={editor.name} self={self} detail={when ? `${verb} ${when}` : verb} page={personPage?.(editor.id)}/>}
    {selected !== undefined ? <label className="board-card-select">
      <input type="checkbox" aria-label={t('Sélectionner « {name} »', { name: board.name })} checked={selected} disabled={disabled} onChange={select}/>
    </label> : <>
      <button type="button" className="board-tile-button board-favorite" title={board.favorite ? t('Retirer des favoris') : t('Ajouter aux favoris')}
        aria-label={t('Favori « {name} »', { name: board.name })} aria-pressed={Boolean(board.favorite)} disabled={favoriteBusy} onClick={toggleFavorite}>
        <Star size={17} aria-hidden="true"/></button>
      <button type="button" className="board-tile-button board-card-menu-button" title={t('Actions du tableau')} aria-label={t('Actions de « {name} »', { name: board.name })}
        aria-haspopup="menu" aria-expanded={menuOpen} onClick={event => toggleMenu(event.currentTarget)}>
        <Ellipsis size={18} aria-hidden="true"/></button>
    </>}
  </>;
}
