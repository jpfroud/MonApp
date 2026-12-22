import { Phone, Plus, SmilePlus, Star } from 'lucide-react';
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import BoardContextMenu, { type BoardContextAction } from '../BoardContextMenu';
import { ReactionsPicker } from '../BoardReactions';
import type { ReactionKind } from '../model';
import { Avatar } from '../ui';
import BarButton from './BarButton';
import Popover from './Popover';

export type PresencePerson = {
  id: string;
  name: string;
  color?: string;
  /** Remplace les initiales : l’animal d’une personne venue sans compte. */
  avatar?: ReactNode;
  /** Rôle affiché sous le nom dans le menu de la personne. */
  role: string;
  animator?: boolean;
  own?: boolean;
  following?: boolean;
  actions: BoardContextAction[];
};

/** Barre de présence, en bas au centre : réactions, personnes en ligne, invitation et appel. */
export default function PresenceBar({ people, total, limit, reactions, showAll, invite, call, children }: {
  people: PresencePerson[];
  total: number;
  limit: number;
  reactions?: { disabled: boolean; error?: string; send: (kind: ReactionKind) => boolean };
  showAll?: (trigger: HTMLButtonElement) => void;
  invite?: () => void;
  call?: { active: boolean; open: boolean; toggle: () => void; ref: React.Ref<HTMLButtonElement> };
  children?: ReactNode;
}) {
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const [reacting, setReacting] = useState<HTMLButtonElement>();
  const bar = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  const shown = people.slice(0, limit);
  const more = total - shown.length;
  const person = shown.find(({ id }) => id === menu?.id);
  if (menu && !person) setMenu(undefined);
  const onlineLabel = `${total} participants en ligne`;
  const closeMenu = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) menu?.anchor.focus({ preventScroll: true });
    setMenu(undefined);
  }, [menu]);
  const closeReactions = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) reacting?.focus({ preventScroll: true });
    setReacting(undefined);
  }, [reacting]);

  // Une personne qui quitte le tableau emporte son avatar : le clavier passe au premier restant.
  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement === document.body) bar.current?.querySelector<HTMLElement>('.presence-avatar')?.focus({ preventScroll: true });
  });

  return <div ref={bar} onFocus={event => { focused.current = event.target; }}
    onBlur={event => { if (event.relatedTarget) focused.current = null; }}
    className="board-bar board-presence" role="group" data-block-canvas-shortcuts aria-label={total === 1 ? 'Présence : 1 personne' : `Présence : ${total} personnes`}>
    {reactions && <BarButton label="Réagir" icon={<SmilePlus size={20} aria-hidden="true"/>} popup="dialog" expanded={Boolean(reacting)}
      disabled={reactions.disabled} onClick={event => setReacting(reacting ? undefined : event.currentTarget)}/>}
    {reacting && reactions && <Popover anchor={reacting} label="Réagir" className="reaction-popover" close={closeReactions}>
      <ReactionsPicker onSend={reactions.send} close={() => closeReactions(true)}/>
      {reactions.error && <p className="form-error" role="alert">{reactions.error}</p>}
    </Popover>}
    {shown.map(({ id, name, color, avatar, own, animator, following }) => <button key={id} type="button" className="presence-avatar"
      aria-label={own ? `${name} (vous)` : name} data-tooltip={own ? `${name} (vous)` : name} data-following={following || undefined}
      aria-haspopup="menu" aria-expanded={menu?.id === id} onClick={event => setMenu(menu?.id === id ? undefined : { id, anchor: event.currentTarget })}>
      {avatar ?? <Avatar name={name} color={color} decorative/>}
      {animator && <span className="presence-role" aria-hidden="true"><Star size={10} fill="currentColor"/></span>}
    </button>)}
    {menu && person && <BoardContextMenu anchor={menu.anchor} label={person.own ? 'Vos options de présence' : `Options pour ${person.name}`}
      header={<div className="presence-card">{person.avatar ?? <Avatar name={person.name} color={person.color} decorative/>}
        <span><strong>{person.name}{person.own && ' (vous)'}</strong><small>{person.role}</small></span></div>}
      actions={person.actions} close={closeMenu}/>}
    {showAll && more > 0 && <BarButton label={onlineLabel} className="presence-more" popup="dialog" text={`+${more}`}
      icon={null} onClick={event => showAll(event.currentTarget)}/>}
    {invite && <BarButton label="Inviter des personnes" icon={<Plus size={20} aria-hidden="true"/>} popup="dialog" onClick={invite}/>}
    {call && <BarButton ref={call.ref} className="board-call-trigger" label="Appel du tableau" icon={<Phone size={18} aria-hidden="true"/>} expanded={call.open}
      badge={call.active && <><i className="bar-dot" aria-hidden="true"/><span className="sr-only">Appel en cours</span></>} onClick={call.toggle}/>}
    {children}
  </div>;
}
