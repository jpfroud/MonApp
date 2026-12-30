import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { usePressAction } from './use-press-action';
import './board-context-menu.css';
import { locale, t } from './i18n/text.ts';

type MenuItem = {
  label: string;
  icon: ReactNode;
  captureOnPress?: boolean;
  /** La commande a disparu pendant l’appui : le geste est abandonné, il faut le dire. */
  interrupted?: () => void;
  danger?: boolean;
  group?: string;
  checked?: boolean;
  checkType?: 'checkbox';
  disabled?: boolean;
  shortcut?: string;
};
export type BoardContextAction = MenuItem & ({ run: () => void; submenu?: undefined } | { submenu: BoardContextAction[]; run?: undefined });

type BoardContextMenuPosition = { x: number; y: number; anchor?: undefined }
  | { anchor: HTMLButtonElement; x?: undefined; y?: undefined };

const margin = 8;
const PressContext = createContext<RefObject<{ button: HTMLButtonElement; interrupted: () => void } | null> | null>(null);
const menuInitial = (label: string) => label.trimStart().normalize('NFD').replace(/\p{Mark}/gu, '').toLocaleLowerCase(locale).at(0);
const clamp = (value: number, size: number, limit: number) => Math.max(margin, Math.min(value, limit - size - margin));

function shortcutLabel(shortcut: string) {
  const alternatives = shortcut.split(' ');
  const mac = /mac|iphone|ipad/iu.test(navigator.platform);
  const selected = alternatives.find(value => value.startsWith(mac ? 'Meta' : 'Control')) ?? alternatives[0];
  return selected.replace('Control', 'Ctrl').replace('Meta', '⌘').replace('Shift', t('Maj'))
    .replace('Delete', t('Suppr')).replace('Backspace', '⌫');
}

/** `plain` : un volet posé à côté du tableau retient les touches seules et laisse passer Annuler, Copier ou Rechercher. */
export function blocksCanvasShortcuts(target: EventTarget | null, modified = false) {
  const area = target instanceof Element && target.closest<HTMLElement>('[data-block-canvas-shortcuts]');
  return Boolean(area) && !(modified && area && area.dataset.blockCanvasShortcuts === 'plain');
}

/**
 * « Tout sélectionner » demandé depuis un bouton, un titre ou un volet : il vise le tableau, au lieu de surligner les textes de l’interface.
 * Les champs et les fenêtres sont écartés avant.
 */
export function selectsWholeBoard(event: globalThis.KeyboardEvent) {
  return event.ctrlKey !== event.metaKey && !event.altKey && event.key.toLowerCase() === 'a'
    && (!blocksCanvasShortcuts(event.target) || event.target instanceof Element && Boolean(event.target.closest('.side-panel, .board-presence')));
}

/** Boutons du menu lui-même, sans ceux du sous-menu ouvert. */
function menuButtons(menu: HTMLElement) {
  return Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled')).filter(button => button.closest('[role=menu]') === menu);
}

function navigateMenu(event: KeyboardEvent<HTMLDivElement>) {
  const navigationKey = ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key);
  const initial = !navigationKey && !event.altKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing
    && /^[\p{Letter}\p{Number}]$/u.test(event.key) ? menuInitial(event.key) : undefined;
  if (!navigationKey && !initial) return;
  const items = menuButtons(event.currentTarget);
  if (!items.length) return;
  const index = items.findIndex(item => item === document.activeElement);
  if (initial) {
    const match = [...items.slice(index + 1), ...items.slice(0, index + 1)]
      .find(item => menuInitial(item.textContent ?? '') === initial);
    if (match) {
      event.preventDefault();
      match.focus();
    }
    return;
  }
  event.preventDefault();
  if (event.key === 'Home') items[0].focus();
  else if (event.key === 'End') items[items.length - 1].focus();
  else {
    const next = event.key === 'ArrowDown' ? index + 1 : index < 0 ? items.length - 1 : index - 1;
    items[(next + items.length) % items.length].focus();
  }
}

function groupActions(actions: BoardContextAction[]) {
  const groups: { label?: string; occurrence: number; actions: BoardContextAction[] }[] = [];
  const occurrences = new Map<string | undefined, number>();
  for (const action of actions) {
    const previous = groups.at(-1);
    if (previous && previous.label === action.group) previous.actions.push(action);
    else {
      const occurrence = occurrences.get(action.group) ?? 0;
      occurrences.set(action.group, occurrence + 1);
      groups.push({ label: action.group, occurrence, actions: [action] });
    }
  }
  return groups;
}

function MenuItems({ actions, finish }: { actions: BoardContextAction[]; finish: () => void }) {
  const bindPress = usePressAction();
  const pressed = useContext(PressContext);
  const [open, setOpen] = useState<{ label: string; focus: boolean }>();
  const hover = useRef(0);
  const hovered = useRef<string>(undefined);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => () => window.clearTimeout(hover.current), []);

  // La souris ouvre et referme le sous-menu au survol ; un court délai laisse traverser la liste en diagonale.
  // Seul un vrai mouvement compte : un sous-menu qui se referme sous une souris immobile fait « entrer » le pointeur dans l’entrée du dessous.
  const hoverItem = (event: ReactPointerEvent, action: BoardContextAction) => {
    if (event.pointerType !== 'mouse' || hovered.current === action.label) return;
    hovered.current = action.label;
    window.clearTimeout(hover.current);
    if (open?.label === action.label) return;
    hover.current = window.setTimeout(() => {
      setOpen(action.submenu && !action.disabled ? { label: action.label, focus: false } : undefined);
    }, action.submenu ? 110 : 260);
  };
  const closeSubmenu = useCallback((label: string) => {
    setOpen(undefined);
    hovered.current = undefined;
    triggers.current.get(label)?.focus({ preventScroll: true });
  }, []);

  return groupActions(actions).map(({ label: group, occurrence, actions: items }) => {
    const buttons = items.map(action => {
      const expanded = open?.label === action.label;
      const common = {
        type: 'button', 'aria-label': action.label, disabled: action.disabled, tabIndex: -1,
        className: action.danger ? 'board-context-menu__danger' : undefined,
        onPointerMove: (event: ReactPointerEvent) => hoverItem(event, action),
        onPointerLeave: () => { hovered.current = undefined; },
      } as const;
      const content = <>{action.icon}<span>{action.label}</span>{action.checked && <Check className="board-context-menu__check" size={16} aria-hidden="true"/>}</>;
      if (action.submenu) return <Fragment key={action.label}>
        <button {...common} role="menuitem" aria-haspopup="menu" aria-expanded={expanded} ref={node => {
          if (node) triggers.current.set(action.label, node);
          return () => { triggers.current.delete(action.label); };
        }} onClick={() => {
          window.clearTimeout(hover.current);
          setOpen({ label: action.label, focus: true });
        }} onKeyDown={event => {
          if (event.key !== 'ArrowRight') return;
          event.preventDefault();
          // Un survol encore en attente refermerait le sous-menu ouvert au clavier.
          window.clearTimeout(hover.current);
          setOpen({ label: action.label, focus: true });
        }}>{content}<i className="board-context-menu__chevron" aria-hidden="true"/></button>
        {expanded && <Submenu label={action.label} actions={action.submenu} focus={open.focus} trigger={() => triggers.current.get(action.label)}
          hold={() => window.clearTimeout(hover.current)} back={() => closeSubmenu(action.label)} finish={finish}/>}
      </Fragment>;
      const run = () => { finish(); action.run(); };
      const press: ReturnType<typeof bindPress> = action.captureOnPress ? bindPress(run) : { onClick: run };
      const { interrupted } = action;
      return <button key={action.label} {...common}
        role={action.checked === undefined ? 'menuitem' : action.checkType === 'checkbox' ? 'menuitemcheckbox' : 'menuitemradio'}
        aria-keyshortcuts={action.shortcut} data-shortcut={action.shortcut ? shortcutLabel(action.shortcut) : undefined}
        aria-checked={action.checked} {...press} onPointerDown={event => {
          press.onPointerDown?.(event);
          if (pressed) pressed.current = interrupted && event.isPrimary && event.button === 0 ? { button: event.currentTarget, interrupted } : null;
        }}>{content}</button>;
    });
    // An unrelated section may disappear while an action is capturing the pointer. Keep its DOM identity.
    const sectionKey = JSON.stringify([group ?? null, occurrence]);
    return group ? <div key={sectionKey} className="board-context-menu__group" role="group" aria-label={group}>{buttons}</div>
      : <Fragment key={sectionKey}>{buttons}</Fragment>;
  });
}

/** Sous-menu à côté de son entrée, ou à la place du menu lorsque la largeur manque. */
function Submenu({ label, actions, focus, trigger, hold, back, finish }: {
  label: string;
  actions: BoardContextAction[];
  focus: boolean;
  trigger: () => HTMLButtonElement | undefined;
  hold: () => void;
  back: () => void;
  finish: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [overlay, setOverlay] = useState(false);
  const labels = actions.map(action => action.label).join('\n');

  useLayoutEffect(() => {
    const element = menu.current;
    const entry = trigger();
    const parent = entry?.closest<HTMLElement>('[role=menu]');
    if (!element || !entry || !parent) return;
    const bounds = element.getBoundingClientRect();
    const beside = parent.getBoundingClientRect();
    const after = beside.right + 2;
    const before = beside.left - bounds.width - 2;
    const fitsAfter = after + bounds.width <= window.innerWidth - margin;
    const covers = !fitsAfter && before < margin;
    setOverlay(covers);
    element.style.left = `${covers ? clamp(beside.left, bounds.width, window.innerWidth) : fitsAfter ? after : before}px`;
    element.style.top = `${clamp(covers ? beside.top : entry.getBoundingClientRect().top - 5, bounds.height, window.innerHeight)}px`;
  }, [labels, overlay, trigger]);

  useLayoutEffect(() => {
    if (!focus || !menu.current) return;
    const items = menuButtons(menu.current);
    (items.find(item => item.getAttribute('aria-checked') === 'true') ?? items.find(item => !item.dataset.back) ?? items[0])?.focus({ preventScroll: true });
  }, [focus]);

  return <div className="board-context-menu" ref={menu} role="menu" aria-label={label} onPointerEnter={hold} onKeyDown={event => {
    if (event.key === 'Tab') return;
    event.stopPropagation();
    if (event.key === 'Escape' || event.key === 'ArrowLeft') {
      event.preventDefault();
      back();
    } else navigateMenu(event);
  }}>
    {overlay && <button type="button" role="menuitem" data-back className="board-context-menu__back" tabIndex={-1} onClick={back}>
      <i className="board-context-menu__chevron board-context-menu__chevron--back" aria-hidden="true"/><span>{label}</span></button>}
    <MenuItems actions={actions} finish={finish}/>
  </div>;
}

export default function BoardContextMenu({ x, y, anchor, align = 'center', downward = false, label, header, actions, focusChecked, passive = false, byPointer = false, close }: BoardContextMenuPosition & {
  /** Alignement horizontal sur l’ancre. */
  align?: 'start' | 'center' | 'end';
  /** Préfère s’ouvrir vers le bas quand la place suffit. */
  downward?: boolean;
  label: string;
  header?: ReactNode;
  actions: BoardContextAction[];
  focusChecked?: boolean;
  /** Ouvert au survol : le clavier reste où il est. */
  passive?: boolean;
  /** Ouvert au clic droit ou au doigt : aucune ligne n’est encadrée ; la première flèche en choisit une. */
  byPointer?: boolean;
  close: (restoreFocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const pressed = useRef<{ button: HTMLButtonElement; interrupted: () => void } | null>(null);
  const actionLabels = actions.map(action => `${action.group ?? ''}|${action.label}`).join('\n');

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const bounds = element.getBoundingClientRect();
    const trigger = anchor?.getBoundingClientRect();
    let left = x ?? margin;
    let top = y ?? margin;
    if (trigger) {
      const above = trigger.top - bounds.height - margin;
      const below = trigger.bottom + margin;
      const before = trigger.left - bounds.width - margin;
      const after = trigger.right + margin;
      left = align === 'start' ? trigger.left : align === 'end' ? trigger.right - bounds.width : trigger.left + (trigger.width - bounds.width) / 2;
      const fitsBelow = below + bounds.height <= window.innerHeight - margin;
      if (above >= margin && !(downward && fitsBelow)) top = above;
      else if (fitsBelow) top = below;
      else if (after + bounds.width <= window.innerWidth - margin || before >= margin) {
        left = after + bounds.width <= window.innerWidth - margin ? after : before;
        top = trigger.top + (trigger.height - bounds.height) / 2;
      } else top = trigger.top < window.innerHeight / 3 ? below : above;
    }
    element.style.left = `${clamp(left, bounds.width, window.innerWidth)}px`;
    element.style.top = `${clamp(top, bounds.height, window.innerHeight)}px`;
    if (!passive && !element.contains(document.activeElement)) {
      const checkedItem = focusChecked ? element.querySelector<HTMLButtonElement>('button[role=menuitemradio][aria-checked=true]:enabled') : null;
      // Tout est grisé : le menu prend lui-même le clavier, sinon Échap ne le fermerait pas.
      (checkedItem ?? (byPointer && !opened.current ? null : element.querySelector<HTMLButtonElement>('button:enabled')) ?? element).focus({ preventScroll: true });
    }
    // Une ligne choisie au clavier puis retirée rend le clavier à la première qui reste.
    opened.current = true;
  }, [x, y, anchor, align, downward, label, actionLabels, focusChecked, passive, byPointer]);

  useEffect(() => {
    const release = (event: PointerEvent) => {
      const press = pressed.current;
      pressed.current = null;
      if (event.type === 'pointerup' && press && !press.button.isConnected) press.interrupted();
    };
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', release);
    return () => {
      document.removeEventListener('pointerup', release);
      document.removeEventListener('pointercancel', release);
    };
  }, []);

  useEffect(() => {
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && !anchor?.contains(event.target)) close(false);
    };
    const dismissOnResize = () => close(!passive);
    // Ouvert au survol, il n’a pas le clavier : Échap le ferme d’où que vienne la touche, et seulement lui.
    const dismissPassive = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || menu.current?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      close(false);
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    window.addEventListener('resize', dismissOnResize);
    if (passive) document.addEventListener('keydown', dismissPassive, true);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      window.removeEventListener('resize', dismissOnResize);
      document.removeEventListener('keydown', dismissPassive, true);
    };
  }, [anchor, close, passive]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (anchor && blocksCanvasShortcuts(anchor) && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      close(true);
      return;
    }
    if (!event.defaultPrevented) navigateMenu(event);
  }

  const container = anchor?.closest('dialog[open]')
    // Un tableau en plein écran n’affiche que son contenu : le menu doit y naître.
    ?? (anchor && document.fullscreenElement?.contains(anchor) ? document.fullscreenElement : document.body);
  return createPortal(<div className="board-context-menu" ref={menu} role="menu" tabIndex={-1} aria-label={label}
    data-block-canvas-shortcuts={anchor && blocksCanvasShortcuts(anchor) ? true : undefined}
    onKeyDown={navigate} onBlur={event => {
      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)
        && !anchor?.contains(event.relatedTarget)) close(false);
    }} onContextMenu={event => event.preventDefault()}>
    {header}
    <PressContext value={pressed}><MenuItems actions={actions} finish={() => close(true)}/></PressContext>
  </div>, container);
}
