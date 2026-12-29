import { Phone, Plus, SmilePlus, Star } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import BoardContextMenu, { type BoardContextAction } from '../BoardContextMenu';
import { ReactionsPicker } from '../BoardReactions';
import type { LiveReactionKind } from '../model';
import { markedName, PersonAvatar, type VisitorAnimal } from '../visitor/identity';
import BarButton from './BarButton';
import Popover from './Popover';
import { plural, t } from '../i18n/text.ts';

export type PresencePerson = {
  id: string;
  name: string;
  color?: string;
  /** Remplace les initiales d’une personne venue sans compte. */
  animal?: VisitorAnimal;
  /** Rôle affiché sous le nom dans le menu de la personne. */
  role: string;
  animator?: boolean;
  own?: boolean;
  following?: boolean;
  /** Un clic sur l’avatar suit la personne ou arrête de la suivre ; sans cette commande, il ouvre le menu. */
  toggleFollow?: () => void;
  actions: BoardContextAction[];
};

const hoverDelay = 300;
const placeOf = ({ clientX, clientY }: { clientX: number; clientY: number }) => `${clientX}:${clientY}`;
const leaveDelay = 250;
const longPressDelay = 500;

/** Barre de présence, en bas au centre : réactions, personnes en ligne, invitation et appel. */
export default function PresenceBar({ people, total, limit, reactions, showAll, allShown, invite, call, children }: {
  people: PresencePerson[];
  total: number;
  limit: number;
  /** `closed` : l’animation les a coupées, et le bouton le dit. */
  reactions?: { disabled: boolean; closed?: boolean; error?: string; send: (kind: LiveReactionKind) => boolean };
  showAll?: () => void;
  allShown?: boolean;
  invite?: () => void;
  call?: { active: boolean; open: boolean; toggle: () => void; ref: React.Ref<HTMLButtonElement> };
  children?: ReactNode;
}) {
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLButtonElement; hovered: boolean }>();
  const timer = useRef(0);
  const longPressed = useRef(false);
  /** Où le pointeur s’est arrêté, et où il était quand un avatar est apparu dessous. */
  const resting = useRef('');
  const appeared = useRef('');
  const [reacting, setReacting] = useState<HTMLButtonElement>();
  const reactionTimer = useRef(0);
  /** Ouverte au survol, la liste se referme quand la souris la quitte ; un clic la garde. */
  const [reactingHovered, setReactingHovered] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  const shown = people.slice(0, limit);
  const more = total - shown.length;
  const person = shown.find(({ id }) => id === menu?.id);
  if (menu && !person) setMenu(undefined);
  const onlineLabel = t('{total} participants en ligne', { total });
  const closeMenu = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) menu?.anchor.focus({ preventScroll: true });
    setMenu(undefined);
  }, [menu]);
  const closeReactions = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) reacting?.focus({ preventScroll: true });
    setReacting(undefined);
  }, [reacting]);

  useEffect(() => {
    const track = (event: globalThis.PointerEvent) => { resting.current = placeOf(event); };
    window.addEventListener('pointermove', track, true);
    return () => {
      window.removeEventListener('pointermove', track, true);
      window.clearTimeout(timer.current);
      window.clearTimeout(reactionTimer.current);
    };
  }, []);

  function openMenu(id: string, anchor: HTMLButtonElement) {
    window.clearTimeout(timer.current);
    setMenu({ id, anchor, hovered: false });
  }

  // La souris ouvre le menu au survol. Le court délai de sortie laisse passer de l’avatar au menu.
  function hoverPerson(id: string, event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    window.clearTimeout(timer.current);
    if (menu?.id === id || menu && !menu.hovered) return;
    const anchor = event.currentTarget.querySelector('button');
    if (!anchor) return;
    timer.current = window.setTimeout(() => setMenu({ id, anchor, hovered: true }), menu ? 0 : hoverDelay);
  }

  // Un avatar qui apparaît sous un pointeur immobile n’est pas survolé : il attend un mouvement.
  function enterPerson(id: string, event: PointerEvent<HTMLElement>) {
    appeared.current = placeOf(event) === resting.current ? resting.current : '';
    if (!appeared.current) hoverPerson(id, event);
  }

  function moveOverPerson(id: string, event: PointerEvent<HTMLElement>) {
    if (!appeared.current || appeared.current === placeOf(event)) return;
    appeared.current = '';
    hoverPerson(id, event);
  }

  function leavePerson(event: PointerEvent<HTMLElement>) {
    appeared.current = '';
    if (event.pointerType !== 'mouse') return;
    window.clearTimeout(timer.current);
    if (menu?.hovered) timer.current = window.setTimeout(() => setMenu(current => current?.hovered ? undefined : current), leaveDelay);
  }

  function hoverReactions(event: PointerEvent<HTMLElement>, anchor: HTMLButtonElement | null) {
    if (event.pointerType !== 'mouse' || event.buttons || !anchor || reactions?.disabled) return;
    window.clearTimeout(reactionTimer.current);
    if (!reacting) reactionTimer.current = window.setTimeout(() => { setReactingHovered(true); setReacting(anchor); }, hoverDelay);
  }

  function leaveReactions(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse') return;
    window.clearTimeout(reactionTimer.current);
    if (reacting && reactingHovered) reactionTimer.current = window.setTimeout(() => setReacting(undefined), leaveDelay);
  }

  function toggleReactions(anchor: HTMLButtonElement) {
    window.clearTimeout(reactionTimer.current);
    setReactingHovered(false);
    setReacting(reacting && !reactingHovered ? undefined : anchor);
  }

  const touched = useRef(false);
  function pressPerson(id: string, event: PointerEvent<HTMLButtonElement>) {
    longPressed.current = false;
    touched.current = event.pointerType === 'touch';
    if (event.pointerType === 'mouse') return;
    const anchor = event.currentTarget;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      longPressed.current = true;
      openMenu(id, anchor);
    }, longPressDelay);
  }

  function releasePerson(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType !== 'mouse') window.clearTimeout(timer.current);
  }

  function activatePerson({ id, toggleFollow }: PresencePerson, anchor: HTMLButtonElement) {
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    window.clearTimeout(timer.current);
    // Au doigt, rien n’annonce le suivi : le menu le propose, au lieu de faire sauter la vue.
    const byTouch = touched.current;
    touched.current = false;
    if (toggleFollow && !byTouch) {
      setMenu(undefined);
      toggleFollow();
    } else if (menu?.id === id && !menu.hovered) setMenu(undefined);
    else openMenu(id, anchor);
  }

  // Une personne qui quitte le tableau emporte son avatar : le clavier passe au premier restant.
  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement === document.body) bar.current?.querySelector<HTMLElement>('.presence-avatar')?.focus({ preventScroll: true });
  });

  return <div ref={bar} onFocus={event => { focused.current = event.target; }}
    onBlur={event => { if (event.relatedTarget) focused.current = null; }}
    className="board-bar board-presence" role="group" data-block-canvas-shortcuts aria-label={plural(total, 'Présence : 1 personne', 'Présence : {total} personnes', { total })}>
    {reactions && <span className="presence-reactions" onPointerEnter={event => hoverReactions(event, event.currentTarget.querySelector('button'))} onPointerLeave={leaveReactions}
      onPointerDownCapture={event => { if (!event.currentTarget.contains(event.target as Node)) setReactingHovered(false); }}><BarButton label={reactions.closed ? t('Réactions coupées par l’animation') : t('Réagir')} icon={<SmilePlus size={20} aria-hidden="true"/>} popup="dialog" expanded={Boolean(reacting)}
      disabled={reactions.disabled} onClick={event => toggleReactions(event.currentTarget)}/>
    {reacting && <Popover anchor={reacting} label={t('Réagir')} className="reaction-popover" passive={reactingHovered} close={closeReactions}>
      <ReactionsPicker onSend={reactions.send}/>
      {reactions.error && <p className="form-error" role="alert">{reactions.error}</p>}
    </Popover>}</span>}
    {shown.map(shownPerson => {
      const { id, name, color, animal, own, animator, following, toggleFollow } = shownPerson;
      const label = own ? `${name} ${t('(vous)')}` : markedName(shownPerson);
      return <span key={id} className="presence-person" onPointerEnter={event => enterPerson(id, event)}
        onPointerMove={event => moveOverPerson(id, event)} onPointerLeave={leavePerson}>
        <button type="button" className="presence-avatar" aria-label={label} data-tooltip={label}
          data-following={following || undefined} aria-pressed={own ? undefined : Boolean(following)}
          aria-description={toggleFollow ? following ? t('Arrêter de suivre sa vue. Flèche haut pour les autres options.') : t('Suivre sa vue. Flèche haut pour les autres options.') : undefined}
          aria-haspopup="menu" aria-expanded={menu?.id === id}
          onPointerDown={event => pressPerson(id, event)} onPointerUp={releasePerson} onPointerCancel={releasePerson}
          onClick={event => activatePerson(shownPerson, event.currentTarget)}
          onContextMenu={event => { event.preventDefault(); openMenu(id, event.currentTarget); }}
          onKeyDown={event => {
            longPressed.current = false;
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault();
            openMenu(id, event.currentTarget);
          }}>
          <PersonAvatar name={name} color={color} animal={animal}/>
          {animator && <span className="presence-role" aria-hidden="true"><Star size={10} fill="currentColor"/></span>}
        </button>
        {menu && person?.id === id && <BoardContextMenu anchor={menu.anchor} label={own ? t('Vos options de présence') : t('Options pour {label}', { label })}
          header={<div className="presence-card"><PersonAvatar name={name} color={color} animal={animal}/>
            <span><strong>{name}{own && ` ${t('(vous)')}`}</strong><small>{person.role}</small></span></div>}
          actions={person.actions} passive={menu.hovered} close={closeMenu}/>}
      </span>;
    })}
    {showAll && more > 0 && <BarButton label={onlineLabel} className="presence-more" active={allShown} text={`+${more}`}
      icon={null} onClick={showAll}/>}
    {invite && <BarButton label={t('Inviter des personnes')} icon={<Plus size={20} aria-hidden="true"/>} popup="dialog" onClick={invite}/>}
    {call && <BarButton ref={call.ref} className="board-call-trigger" label={t('Appel du tableau')} icon={<Phone size={18} aria-hidden="true"/>} expanded={call.open}
      badge={call.active && <><i className="bar-dot" aria-hidden="true"/><span className="sr-only">{t('Appel en cours')}</span></>} onClick={call.toggle}/>}
    {children}
  </div>;
}
