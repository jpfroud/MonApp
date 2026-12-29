import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Move } from 'lucide-react';
import type { CommandEnvironment, CommandQueue, DropReason, QueuedCommand } from '../command-queue';
import { navigateByPlace } from '../board-shell/grid-navigation';
import { useCommandQueue } from '../use-command-queue';
import { isBackToBoard } from '../keyboard/back-to-board';
import { outdatedPress, usePressAction } from '../use-press-action';
import { TextEditingContext } from './text-target';
import './object-bar.css';
import { t } from '../i18n/text.ts';

/** Liste des types : toutes les natures d’objet l’ont, elle reste donc ouverte quand l’objet en change. */
export const typePanel = 'type';

type OpenPanel = { owner: string; kind: string; locked: boolean; id: string; keyboard: boolean; lost?: QueuedCommand['lost'] };
type Bar = {
  open?: OpenPanel;
  host: HTMLElement | null;
  /** `lost` : relevé à l’ouverture, il dit si la cible n’est plus celle que la personne a vue. */
  show: (id: string, keyboard: boolean, lost?: QueuedCommand['lost']) => void;
  close: (restoreFocus?: boolean) => void;
  /** Rend la main au texte en cours de saisie, sinon au canevas. */
  leave: () => void;
  /** Lance la commande à son tour, tant que la barre vise le même objet et la même nature. Rend de quoi y renoncer. */
  request: (command: QueuedCommand) => () => boolean;
  /** Les écritures précédentes laissent agir sur la cible ; `confirmed` : plus aucune n’est en route sur elle. */
  settled: (confirmed: boolean) => boolean;
  /** Relevé maintenant, il dit plus tard si une autre personne a modifié la cible. */
  untouched?: () => QueuedCommand['lost'];
  /** Annonce une commande que le dernier état ne permet plus. */
  drop: (reason?: DropReason) => void;
};

/** Barre sans tableau partagé, comme celle d’un post-it privé : rien n’est jamais en route. */
const alone: CommandEnvironment = { fresh: () => true, online: () => true, selection: () => '', tool: () => '', context: () => '',
  calm: () => true, lastOrder: () => 0, steps: () => [], undone: () => undefined, report: () => {} };

const BarContext = createContext<Bar | null>(null);

export function useObjectBar() {
  const bar = useContext(BarContext);
  if (!bar) throw new Error(t('Cette commande appartient à la barre d’objet.'));
  return bar;
}

const focusable = ':is(button, input, select, [tabindex="0"]):not(:disabled)';

type Readiness = {
  /** Une confirmation est attendue : la commande partira ensuite, sans être perdue. */
  busy?: boolean;
  disabled?: boolean;
  /** Termine d’abord la saisie en cours. */
  endsText?: boolean;
  /** Ne laisse pas d’étape à annuler : ouvre une fenêtre, change la sélection ou l’affichage. */
  aside?: boolean;
  /** Inverse ou remplace ce que l’écran montre : retenue, elle est abandonnée si une autre personne vient de le changer. */
  toggles?: boolean;
};

/**
 * Retient une commande demandée pendant une saisie ou un enregistrement, puis l’exécute une seule fois à partir de l’état confirmé.
 * Plusieurs commandes retenues partent une à une, dans l’ordre des demandes. Un changement de sélection ou une attente trop longue
 * les abandonne, en le disant. L’appel rend de quoi retirer la commande : faux si elle est déjà partie.
 */
export function useWhenReady<Args extends unknown[]>(run: (...args: Args) => unknown,
  { busy, disabled = false, endsText = false, aside = false, view = false, toggles = false, answers = false, pressed, dropped }: Readiness & {
    view?: boolean;
    /** Repère pris à l’appui : ce qu’une autre personne change avant le relâchement compte aussi. */
    pressed?: RefObject<QueuedCommand['lost']>;
    /** La commande explique elle-même ce qu’une autre personne a changé pendant l’appui. */
    answers?: boolean;
    /** Appelée à la place de la commande si elle est abandonnée. */
    dropped?: (...args: Args) => void;
  }) {
  const { request, settled, untouched, drop } = useObjectBar();
  const editing = useContext(TextEditingContext);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // Sans `busy`, la commande n’attend que la fin de la saisie et des écritures en lot.
  const ready = () => !disabled && !(endsText && editing) && (view || !busy && settled(busy !== undefined));
  const latest = useRef({ run, ready, dropped });
  latest.current = { run, ready, dropped };
  return (...args: Args) => {
    if (view && ready()) { run(...args); return () => false; }
    // Gardée depuis un appui dépassé, la commande attendrait toujours une réponse déjà reçue.
    const outdated = outdatedPress();
    if (outdated && busy && !answers && latest.current.run !== run) {
      drop(outdated);
      dropped?.(...args);
      return () => false;
    }
    // Le texte est demandé avant la commande qui le termine.
    if (endsText) editing?.commit();
    let waited = false;
    const lost = toggles ? pressed?.current ?? untouched?.() : undefined;
    if (pressed) pressed.current = undefined;
    const withdraw = request({ kind: view ? 'view' : aside ? 'aside' : undefined, ready: () => latest.current.ready(),
      run: () => (waited ? latest.current.run : run)(...args), dropped: () => latest.current.dropped?.(...args),
      lost: step => mounted.current ? lost?.(step) : 'late' });
    waited = true;
    return withdraw;
  };
}

/**
 * Barre flottante d’une sélection, identique pendant la saisie du texte.
 * Un seul panneau s’ouvre à la fois, sous son icône, sans déplacer la barre.
 */
export default function ObjectBar({ label, description, owner, kind = '', locked = false, request, focusCanvas, queue, settled, untouched, pinned, children }: {
  label: string;
  description?: string;
  /** Identité de la cible : un panneau se ferme lorsqu’elle change. */
  owner: string;
  /** Nature de la cible : son changement ferme aussi les panneaux, sauf la liste des types. */
  kind?: string;
  /** Un verrou qui change ferme les panneaux, sauf le sien quand la personne l’a posé elle-même. Une commande retenue garde sa cible. */
  locked?: boolean;
  /** Panneau demandé depuis le canevas ou un menu ; il s’ouvre une seule fois. */
  request?: { id: string; done: () => void };
  focusCanvas: () => void;
  /** File des commandes du tableau : celles de la barre y prennent rang avec les autres. */
  queue?: CommandQueue;
  settled?: Bar['settled'];
  untouched?: Bar['untouched'];
  /** Commandes qui restent visibles à droite quand les autres défilent. */
  pinned?: ReactNode;
  children: ReactNode;
}) {
  const editing = useContext(TextEditingContext);
  const bar = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<OpenPanel>();
  const [scrolls, setScrolls] = useState(false);
  const open = panel?.owner === owner && (panel.kind === kind || panel.id === typePanel) && (panel.locked === locked || panel.lost && !panel.lost(0))
    ? panel : undefined;
  const editor = useRef(editing);
  editor.current = editing;

  const leave = useCallback(() => {
    if (editor.current) editor.current.focus();
    else focusCanvas();
  }, [focusCanvas]);
  const mouse = useRef(false);
  /** Le dernier geste dans la barre est une validation au clavier, ou un doigt : Suppr n’y est pas à portée. */
  const entered = useRef(false);
  mouse.current = open !== undefined && !open.keyboard;
  const close = useCallback((restoreFocus = false) => {
    if (restoreFocus) {
      const trigger = row.current?.querySelector<HTMLElement>('[aria-expanded="true"]');
      const active = document.activeElement;
      if (!active || active === document.body || bar.current?.contains(active)) {
        // Ouvert à la souris, le panneau rend le clavier au tableau : Suppr agit aussitôt sur l’objet. Ouvert ou validé au clavier, il le rend à son bouton.
        if (mouse.current && !entered.current) leave();
        else trigger?.focus({ preventScroll: true });
      }
    }
    setPanel(undefined);
  }, [leave]);
  const show = useCallback<Bar['show']>((id, keyboard, lost) => setPanel({ owner, kind, locked, id, keyboard, lost }), [owner, kind, locked]);
  const own = useCommandQueue(alone);
  const commands = queue ?? own;
  const latest = useRef({ target: '', settled, untouched });
  useLayoutEffect(() => { latest.current = { target: JSON.stringify([owner, kind]), settled, untouched }; });
  const enqueue = useCallback((command: QueuedCommand) => {
    // Une commande retenue vise l’objet et sa nature : elle ne part pas sur un objet converti entre-temps.
    const { target } = latest.current;
    return commands.request({ ...command, lost: step => target === latest.current.target ? command.lost?.(step) : 'late' });
  }, [commands]);
  const context = useMemo<Bar>(() => ({ open, host, show, close, leave, request: enqueue,
    settled: confirmed => latest.current.settled?.(confirmed) ?? true, untouched: () => latest.current.untouched?.(),
    drop: (reason = 'late') => commands.environment.report(reason) }),
  [open, host, show, close, leave, enqueue, commands]);

  useLayoutEffect(() => {
    if (panel && !open) setPanel(undefined);
    // Le verrou posé par la personne laisse le panneau ouvert ; celui qu’une autre change ensuite le ferme.
    else if (open && open.locked !== locked) setPanel({ ...open, locked });
  }, [panel, open, locked]);
  useLayoutEffect(() => {
    if (!request) return;
    let frame = 0, waits = 0;
    const answer = () => {
      // La barre d’un objet qu’on vient de choisir reste cachée jusqu’à sa mise en place : elle ne prendrait pas le clavier.
      if (waits < 30 && bar.current && getComputedStyle(bar.current).visibility === 'hidden') {
        waits += 1;
        frame = requestAnimationFrame(answer);
        return;
      }
      // Toujours cachée, elle ouvrirait un champ sans le clavier : la frappe et Suppr tomberaient sur l’objet.
      if (!bar.current || getComputedStyle(bar.current).visibility !== 'hidden') setPanel({ owner, kind, locked, id: request.id, keyboard: true });
      request.done();
    };
    answer();
    return () => cancelAnimationFrame(frame);
  }, [request, owner, kind, locked]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !bar.current?.contains(event.target)) setPanel(undefined);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      // Une étape interne au panneau se referme seule avant lui.
      if (event.target instanceof Element && event.target.closest('[data-panel-step]')) return;
      event.preventDefault();
      event.stopPropagation();
      entered.current = false;
      close(true);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open, close]);

  // Une commande peut disparaître avec un changement : le clavier reste dans le panneau ouvert s’il a une saisie, sinon il revient au canevas.
  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement !== document.body) return;
    const field = host?.querySelector<HTMLElement>(open?.id === typePanel ? 'button:not(:disabled)' : '[data-autofocus]');
    if (field) field.focus({ preventScroll: true });
    else leave();
  });
  useLayoutEffect(() => () => {
    const control = focused.current;
    if (control) requestAnimationFrame(() => {
      if (!control.isConnected && document.activeElement === document.body) focusCanvas();
    });
  }, [focusCanvas]);

  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    // Les infobulles débordent de la barre : elle ne défile que si la place manque réellement.
    const measure = () => {
      const available = bar.current?.parentElement?.clientWidth ?? 0;
      const hidden = element.scrollWidth - element.clientWidth;
      setScrolls(element.scrollWidth > Math.ceil(element.clientWidth) + 1 && available > 0);
      // Le bord s’estompe du côté où il reste des commandes à découvrir.
      element.toggleAttribute('data-more-before', element.scrollLeft > 2);
      element.toggleAttribute('data-more-after', element.scrollLeft < hidden - 2);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', measure);
    };
  }, [children, pinned]);

  return <BarContext value={context}>
    <div ref={bar} className="object-bar" role="group" aria-label={label} aria-description={description} aria-busy={commands.waiting || undefined}
      onFocus={event => { focused.current = event.target; }}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) focused.current = null;
      }}
      onKeyDownCapture={event => { entered.current = event.key === 'Enter' || event.key === ' '; }}
      onPointerDownCapture={event => {
        entered.current = event.pointerType !== 'mouse';
        // La poignée part au premier geste : la saisie se termine avant que le canevas ne la reçoive.
        if (event.target instanceof Element && event.target.closest('[data-selection-toolbar-move]')) editor.current?.commit();
      }}
      onMouseDown={event => {
        const target = event.target instanceof Element ? event.target : null;
        const active = document.activeElement;
        // Le canevas ou le texte gardent le clavier : Suppr, les raccourcis et la frappe continuent après un clic.
        if (!target?.closest('input, select, textarea') && active && !event.currentTarget.contains(active)
          && active.closest('.canevif-canvas')) event.preventDefault();
      }}
      onKeyDown={event => {
        if (!event.ctrlKey && !event.metaKey && !isBackToBoard(event.nativeEvent)) event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          leave();
        }
      }}>
      <div className="object-bar__line">
        <div ref={row} className="object-bar__row" data-scrolls={scrolls || undefined}>{children}</div>
        {pinned && <div className="object-bar__pinned">{pinned}</div>}
      </div>
      <div ref={setHost} className="object-bar__panels"/>
    </div>
  </BarContext>;
}

/** Suite de commandes voisines ; un trait fin la sépare de la précédente. */
export function BarGroup({ label, children }: { label?: string; children: ReactNode }) {
  return <div className="object-bar__group" role={label ? 'group' : undefined} aria-label={label}>{children}</div>;
}

type ButtonProps = Readiness & {
  label: string;
  hint?: string;
  icon: ReactNode;
  text?: string;
  pressed?: boolean | 'mixed';
  /** Motif annoncé lorsqu’une commande est momentanément indisponible. */
  description?: string;
  className?: string;
  shortcut?: string;
  id?: string;
  ref?: RefObject<HTMLButtonElement | null>;
};

export function BarAction<Seen = undefined>({ label, hint, icon, text, pressed, expanded, busy, disabled, description, className = '', shortcut, endsText, aside, toggles, id, ref, seen, run }: ButtonProps & {
  /** Fenêtre ouverte par la commande, si elle en a une. */
  expanded?: boolean;
  /** État montré par le bouton : la commande reçoit celui de l’appui, même si elle attend. */
  seen?: Seen;
  run: (seen?: Seen) => unknown;
}) {
  const press = usePressAction();
  const bar = useObjectBar();
  const untouched = useRef<QueuedCommand['lost']>(undefined);
  const start = useWhenReady((seen?: Seen) => run(seen), { busy, disabled, endsText, aside: aside ?? expanded !== undefined, toggles, answers: seen !== undefined, pressed: untouched });
  return <button ref={ref} id={id} type="button" className={`object-bar__button${text ? ' object-bar__button--text' : ''} ${className}`.trimEnd()}
    aria-label={label} aria-pressed={pressed} aria-haspopup={expanded === undefined ? undefined : 'dialog'} aria-expanded={expanded}
    aria-disabled={disabled || undefined} aria-description={description} aria-keyshortcuts={shortcut}
    data-tooltip={hint ?? label} {...press<QueuedCommand['lost']>(lost => { untouched.current = lost; start(seen); }, disabled, () => toggles ? bar.untouched?.() : undefined)}>
    {icon}{text && <span>{text}</span>}
  </button>;
}

/** Poignée de déplacement : la glisser déplace l’objet, un clic le confie au pointeur. */
export function MoveHandle({ objectId, label, run }: { objectId: string; label: string; run: () => void }) {
  return <button type="button" className="object-bar__button selection-toolbar-move" data-selection-toolbar-move={objectId}
    aria-label={label} data-tooltip={t('{label} (glisser ou cliquer)', { label })} onClick={run}><Move size={17} aria-hidden="true"/></button>;
}

type Placement = 'center' | 'start';

function placePanel(panel: HTMLElement, trigger: HTMLElement, align: Placement, keepsObject: boolean) {
  const bar = trigger.closest<HTMLElement>('.object-bar');
  const canvas = bar?.closest<HTMLElement>('.canevif-canvas');
  if (!bar) return;
  const frame = bar.getBoundingClientRect();
  const button = trigger.getBoundingClientRect();
  const outer = canvas?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const inset = (side: string) => {
    const value = Number.parseFloat(getComputedStyle(bar).getPropertyValue(`--object-bar-inset-${side}`));
    return Number.isFinite(value) ? value : 0;
  };
  const edge = 8, gap = 8;
  const free = { left: outer.left + inset('left') + edge, right: outer.right - inset('right') - edge,
    top: outer.top + inset('top') + edge, bottom: outer.bottom - inset('bottom') - edge };
  panel.style.maxHeight = '';
  const { width, height } = panel.getBoundingClientRect();
  const below = free.bottom - frame.bottom - gap;
  const above = frame.top - gap - free.top;
  let onTop = height > below && above > below;
  // Fenêtre étroite : le panneau passe du côté opposé à l’objet plutôt que de cacher le texte en cours de saisie.
  if (keepsObject && outer.width < 600) {
    const objectEdge = (name: string) => outer.top + Number.parseFloat(getComputedStyle(bar).getPropertyValue(name));
    if (frame.bottom <= objectEdge('--object-top') && above >= 120) onTop = true;
    else if (frame.top >= objectEdge('--object-bottom') && below >= 120) onTop = false;
  }
  const room = Math.max(120, onTop ? above : below);
  if (height > room) panel.style.maxHeight = `${Math.floor(room)}px`;
  const shown = Math.min(height, room);
  const wanted = align === 'start' ? button.left : button.left + (button.width - width) / 2;
  const left = Math.max(free.left, Math.min(wanted, free.right - width));
  panel.style.left = `${Math.round(left - frame.left)}px`;
  panel.style.top = `${Math.round(onTop ? -gap - shown : frame.height + gap)}px`;
  panel.dataset.side = onTop ? 'top' : 'bottom';
}

/** Panneau ancré à son bouton ; il reste dans le tableau quel que soit le déplacement de la barre. */
export function PanelSurface({ trigger, role = 'group', label, id, className = '', align = 'center', keepsObject = false, focusSelector, onKeyDown, children }: {
  trigger: RefObject<HTMLElement | null>;
  role?: 'group' | 'menu';
  label: string;
  id?: string;
  className?: string;
  align?: Placement;
  /** Sur une fenêtre étroite, laisse l’objet visible quitte à défiler. */
  keepsObject?: boolean;
  /** Première commande recevant le clavier ; à défaut, le choix actif ou la première commande. */
  focusSelector?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}) {
  const { open, host, close } = useObjectBar();
  const surface = useRef<HTMLDivElement>(null);
  const keyboard = open?.keyboard;

  useLayoutEffect(() => {
    const panel = surface.current;
    const button = trigger.current;
    if (!panel || !button) return;
    const place = () => placePanel(panel, button, align, keepsObject);
    place();
    const resize = new ResizeObserver(place);
    resize.observe(panel);
    const bar = button.closest('.object-bar');
    if (bar) resize.observe(bar);
    // La barre suit l’objet et la vue ; le panneau reste dans la zone libre.
    const moves = new MutationObserver(place);
    const moving = bar?.parentElement;
    if (moving) moves.observe(moving, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', place);
    return () => {
      resize.disconnect();
      moves.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [align, host, keepsObject, trigger]);

  useLayoutEffect(() => {
    const panel = surface.current;
    if (!panel) return;
    const field = panel.querySelector<HTMLElement>('[data-autofocus]');
    if (!keyboard) {
      field?.focus({ preventScroll: true });
      return;
    }
    const target = (focusSelector ? panel.querySelector<HTMLElement>(focusSelector) : field)
      ?? panel.querySelector<HTMLElement>(`:is([aria-pressed="true"], [aria-checked="true"])${focusable}`)
      ?? panel.querySelector<HTMLElement>(focusable);
    target?.focus({ preventScroll: true });
  }, [keyboard, host]);

  if (!host) return null;
  return createPortal(<div ref={surface} id={id} className={`object-bar__panel ${className}`.trimEnd()} role={role} aria-label={label}
    // Firefox laisse à moitié cachée une commande que le bas du panneau coupe.
    onFocus={event => { if (event.target.matches(':focus-visible')) event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}
    onKeyDown={event => {
      if (event.key === 'Tab') {
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(focusable)).filter(item => item.offsetParent !== null);
        const last = event.shiftKey ? items[0] : items.at(-1);
        // Un menu se quitte d’une seule tabulation ; un panneau, après sa dernière commande.
        if (role === 'menu' || event.target === last) {
          event.preventDefault();
          close(true);
        }
        return;
      }
      onKeyDown?.(event);
    }}>{children}</div>, host);
}

/** Bouton ouvrant un panneau de réglages. */
export function BarPanel({ id, label, hint, icon, text, pressed, disabled, description, className = '', shortcut, endsText, panelLabel, panelClass, align, keepsObject, focusSelector, children }: ButtonProps & {
  id: string;
  panelLabel?: string;
  panelClass?: string;
  align?: Placement;
  keepsObject?: boolean;
  focusSelector?: string;
  children: ReactNode | ((close: (restoreFocus?: boolean) => void) => ReactNode);
}) {
  const bar = useObjectBar();
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const expanded = bar.open?.id === id && !disabled;
  const show = useWhenReady((keyboard: boolean) => bar.show(id, keyboard), { disabled, endsText, view: true });
  return <>
    <button ref={trigger} type="button" className={`object-bar__button${text ? ' object-bar__button--text' : ''} ${className}`.trimEnd()}
      aria-label={label} aria-pressed={pressed} aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
      aria-disabled={disabled || undefined} aria-description={description} aria-keyshortcuts={shortcut} data-tooltip={hint ?? label}
      onClick={event => {
        if (disabled) return;
        if (expanded) bar.close(true);
        else show(event.detail === 0);
      }}>{icon}{text && <span>{text}</span>}</button>
    {expanded && <PanelSurface id={panelId} trigger={trigger} label={panelLabel ?? label} className={panelClass} align={align} keepsObject={keepsObject} focusSelector={focusSelector}>
      {typeof children === 'function' ? children(bar.close) : children}
    </PanelSurface>}
  </>;
}

export type BarChoice = {
  label: string;
  /** Texte visible lorsque le nom complet serait trop long. */
  text?: string;
  icon?: ReactNode;
  checked?: boolean;
  shortcut?: string;
  shortcutText?: string;
  disabled?: boolean;
  group?: string;
  /** Appelé au relâchement si le choix a disparu pendant l’appui : le geste n’a rien fait, l’utilisateur doit le savoir. */
  interrupted?: () => void;
  run: () => void;
};

/** L’écoute vit hors du composant : celui-ci a justement disparu lorsqu’elle sert. */
function watchInterruption(button: HTMLButtonElement, interrupted: () => void) {
  const release = (event: PointerEvent) => {
    document.removeEventListener('pointerup', release);
    document.removeEventListener('pointercancel', release);
    if (event.type === 'pointerup' && !button.isConnected) interrupted();
  };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);
}

/** Flèches, début et fin dans une liste de choix. */
export function moveInMenu(event: KeyboardEvent<HTMLDivElement>) {
  const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
  if (!step && event.key !== 'Home' && event.key !== 'End') return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  if (!items.length) return;
  event.preventDefault();
  const index = items.findIndex(item => item === document.activeElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + step + items.length) % items.length;
  items[next].focus({ preventScroll: false });
}

/** Un choix attend comme toute commande, puis se cherche dans la liste à jour. */
export function useReadyChoices(choices: readonly BarChoice[], readiness: Readiness): readonly BarChoice[] {
  const { drop } = useObjectBar();
  const choose = useWhenReady((name: string) => {
    const choice = choices.find(({ label, disabled }) => label === name && !disabled);
    if (choice) choice.run();
    else drop();
  }, readiness);
  return choices.map(choice => ({ ...choice, run: () => choose(choice.label) }));
}

export function ChoiceList({ choices, done }: { choices: readonly BarChoice[]; done: () => void }) {
  const press = usePressAction();
  return choices.map((choice, index) => {
    const separated = index > 0 && choice.group !== choices[index - 1].group;
    const pressing = press(() => { done(); choice.run(); }, choice.disabled);
    const { interrupted } = choice;
    return <button key={choice.label} type="button" className="object-bar__choice" data-separated={separated || undefined}
      role={choice.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={choice.checked} aria-label={choice.label}
      aria-keyshortcuts={choice.shortcut} disabled={choice.disabled} tabIndex={-1}
      {...pressing} onPointerDown={event => {
        pressing.onPointerDown?.(event);
        if (interrupted && !choice.disabled && event.isPrimary && event.button === 0) watchInterruption(event.currentTarget, interrupted);
      }}>
      {choice.icon && <span className="object-bar__choice-icon">{choice.icon}</span>}
      <span className="object-bar__choice-text">{choice.text ?? choice.label}</span>
      {choice.shortcutText && <kbd>{choice.shortcutText}</kbd>}
      {choice.checked && <Check className="object-bar__choice-check" size={15} aria-hidden="true"/>}
    </button>;
  });
}

/** Bouton ouvrant une liste de choix ; `inline` les aligne en icônes, comme l’alignement du texte. */
export function BarMenu({ id, label, hint, icon, text, pressed, busy, disabled, description, className = '', endsText, aside, toggles, menuLabel, inline, grid, align, chevron, choices }: ButtonProps & {
  id: string;
  menuLabel?: string;
  inline?: boolean;
  /** Icônes rangées en grilles : le groupe de chaque choix est alors le titre de la sienne. */
  grid?: boolean;
  align?: Placement;
  chevron?: boolean;
  choices: readonly BarChoice[];
}) {
  const bar = useObjectBar();
  const trigger = useRef<HTMLButtonElement>(null);
  const press = usePressAction();
  const panelId = useId();
  const expanded = bar.open?.id === id && !disabled;
  const show = useWhenReady((keyboard: boolean) => bar.show(id, keyboard, toggles ? bar.untouched?.() : undefined), { disabled, endsText, view: true });
  const done = () => bar.close(true);
  const ready = useReadyChoices(choices, { busy, disabled, aside, toggles });
  return <>
    <button ref={trigger} type="button" className={`object-bar__button${text ? ' object-bar__button--text' : ''}${chevron ? ' object-bar__button--menu' : ''} ${className}`.trimEnd()}
      aria-label={label} aria-haspopup="menu" aria-expanded={expanded} aria-controls={expanded ? panelId : undefined} aria-pressed={pressed}
      aria-disabled={disabled || undefined} aria-description={description} data-tooltip={hint ?? label}
      onClick={event => {
        if (disabled) return;
        if (expanded) done();
        else show(event.detail === 0);
      }}>{icon}{text && <span>{text}</span>}{chevron && <ChevronDown size={11} strokeWidth={2.4} aria-hidden="true"/>}</button>
    {expanded && <PanelSurface id={panelId} role="menu" trigger={trigger} label={menuLabel ?? label} align={align}
      className={inline ? 'object-bar__icons' : grid ? 'shape-switch' : 'object-bar__menu'} onKeyDown={grid ? navigateByPlace : moveInMenu}>
      {inline ? ready.map(choice => <button key={choice.label} type="button" className="object-bar__button" role="menuitemradio" tabIndex={-1}
        aria-label={choice.label} aria-checked={choice.checked ?? false} data-tooltip={choice.text ?? choice.label} disabled={choice.disabled}
        {...press(() => { done(); choice.run(); }, choice.disabled)}>{choice.icon}</button>)
        : grid ? <ChoiceGrid choices={ready} done={done}/> : <ChoiceList choices={ready} done={done}/>}
    </PanelSurface>}
  </>;
}

/** Choix montrés par leur dessin, une grille par groupe ; le choix actuel est sur fond noir. `tabbable` : dans un panneau, Tab les atteint aussi. */
export function ChoiceGrid({ choices, tabbable, done }: { choices: readonly BarChoice[]; tabbable?: boolean; done: () => void }) {
  const press = usePressAction();
  const groups = new Map<string, BarChoice[]>();
  for (const choice of choices) groups.set(choice.group ?? '', [...groups.get(choice.group ?? '') ?? [], choice]);
  return Array.from(groups, ([label, items]) => <div key={label} className="shape-switch__group">
    {label && <p aria-hidden="true">{label}</p>}
    <div className="shape-switch__grid" role="group" aria-label={label || undefined}>
      {items.map(choice => <button key={choice.label} type="button" className="object-bar__button" role={choice.checked === undefined ? 'menuitem' : 'menuitemradio'}
        aria-checked={choice.checked} aria-label={choice.label} title={choice.label} disabled={choice.disabled} tabIndex={tabbable ? undefined : -1}
        {...press(() => { done(); choice.run(); }, choice.disabled)}>{choice.icon}</button>)}
    </div>
  </div>);
}
