import { DoorOpen, FileText, Search, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { BoardSummary } from '../model';
import { filterRooms, matchesBoard, openedFirst, type Openings, type Room } from './home-data';
import { t } from '../i18n/text.ts';

type Suggestion = { id: string; run: () => void } & ({ kind: 'board'; board: BoardSummary } | { kind: 'room'; room: Room } | { kind: 'all' });

/** Recherche centrale : propositions pendant la saisie, page de résultats avec Entrée. */
export default function HomeSearch({ value, setValue, boards, openings, rooms, placeOf, openBoard, openRoom, submit }: {
  value: string; setValue: (value: string) => void; boards: readonly BoardSummary[]; openings: Openings; rooms: readonly Room[]; placeOf: (board: BoardSummary) => string;
  openBoard: (id: string) => void; openRoom: (room: Room) => void; submit: (query: string) => void;
}) {
  const list = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const query = value.trim();
  const suggestions: Suggestion[] = !query ? [] : [
    ...openedFirst(boards.filter(board => matchesBoard(board, query)), openings).slice(0, 6).map(board => ({ kind: 'board' as const, id: board.id, board, run: () => openBoard(board.id) })),
    ...filterRooms(rooms, 'all', query).slice(0, 3).map(room => ({ kind: 'room' as const, id: room.id, room, run: () => openRoom(room) })),
    { kind: 'all', id: 'all', run: () => submit(query) },
  ];
  const shown = open && suggestions.length > 0;
  const chosen = shown ? suggestions[active] : undefined;
  function choose(suggestion: Suggestion) {
    setOpen(false);
    setActive(-1);
    suggestion.run();
  }

  return <div className="home-search" role="search" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <Search size={18} aria-hidden="true"/>
    <input ref={input} type="search" role="combobox" aria-label={t('Rechercher un tableau')} placeholder={t('Rechercher un tableau, un salon ou un contenu')} value={value}
      maxLength={80} autoComplete="off" aria-expanded={shown} aria-controls={list} aria-autocomplete="list"
      aria-activedescendant={chosen ? `${list}-${active}` : undefined} onFocus={() => setOpen(true)}
      onChange={event => { setValue(event.currentTarget.value); setOpen(true); setActive(-1); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (!suggestions.length) return;
          event.preventDefault();
          setOpen(true);
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive(current => shown ? (current + step + suggestions.length + (current < 0 && step < 0 ? 1 : 0)) % suggestions.length : 0);
        } else if (event.key === 'Enter' && query) {
          event.preventDefault();
          if (chosen) choose(chosen);
          else { setOpen(false); submit(query); }
        } else if (event.key === 'Escape' && (shown || value)) {
          event.preventDefault();
          if (shown) setOpen(false);
          else setValue('');
        }
      }}/>
    {value && <button type="button" className="home-search-clear" aria-label={t('Effacer la recherche')} onClick={() => { setValue(''); input.current?.focus(); }}>
      <X size={16} aria-hidden="true"/></button>}
    <ul id={list} role="listbox" aria-label={t('Propositions')} hidden={!shown}>{shown && suggestions.map((suggestion, index) => <li key={`${suggestion.kind}-${suggestion.id}`}
      id={`${list}-${index}`} role="option" aria-selected={index === active} data-kind={suggestion.kind}
      onPointerDown={event => event.preventDefault()} onPointerMove={() => setActive(index)} onClick={() => choose(suggestion)}>
      {suggestion.kind === 'board' ? <><FileText size={17} aria-hidden="true"/><span dir="auto">{suggestion.board.name}</span><small>{placeOf(suggestion.board)}</small></>
        : suggestion.kind === 'room' ? <><DoorOpen size={17} aria-hidden="true"/><span dir="auto">{suggestion.room.name}</span><small>{t('Salon')}</small></>
          : <><Search size={17} aria-hidden="true"/><span>{t('Chercher « {query} » partout, contenus compris', { query })}</span></>}
    </li>)}</ul>
  </div>;
}
