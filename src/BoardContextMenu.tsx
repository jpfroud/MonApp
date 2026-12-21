import { Fragment, useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { usePressAction } from './use-press-action';
import './board-context-menu.css';

export type BoardContextAction = {
  label: string;
  icon: ReactNode;
  run: () => void;
  captureOnPress?: boolean;
  danger?: boolean;
  group?: string;
  checked?: boolean;
  checkType?: 'checkbox';
  disabled?: boolean;
  shortcut?: string;
};

type BoardContextMenuPosition = { x: number; y: number; anchor?: undefined }
  | { anchor: HTMLButtonElement; x?: undefined; y?: undefined };

const menuInitial = (label: string) => label.trimStart().normalize('NFD').replace(/\p{Mark}/gu, '').toLocaleLowerCase('fr').at(0);

function shortcutLabel(shortcut: string) {
  const alternatives = shortcut.split(' ');
  const mac = /mac|iphone|ipad/iu.test(navigator.platform);
  const selected = alternatives.find(value => value.startsWith(mac ? 'Meta' : 'Control')) ?? alternatives[0];
  return selected.replace('Control', 'Ctrl').replace('Meta', '⌘').replace('Shift', 'Maj')
    .replace('Delete', 'Suppr').replace('Backspace', '⌫');
}

export function blocksCanvasShortcuts(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('[data-block-canvas-shortcuts]'));
}

export default function BoardContextMenu({ x, y, anchor, sideBoundary, label, preview, actions, focusChecked, close }: BoardContextMenuPosition & {
  sideBoundary?: HTMLElement;
  label: string;
  preview?: string;
  actions: BoardContextAction[];
  focusChecked?: boolean;
  close: (restoreFocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const bindPress = usePressAction();
  const previewId = useId();
  const actionLabels = actions.map(action => `${action.group ?? ''}|${action.label}`).join('\n');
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

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const margin = 8;
    const bounds = element.getBoundingClientRect();
    const trigger = anchor?.getBoundingClientRect();
    const side = sideBoundary?.getBoundingClientRect();
    let left = x ?? margin;
    let top = y ?? margin;
    if (trigger) {
      const above = trigger.top - bounds.height - margin;
      const below = trigger.bottom + margin;
      const before = trigger.left - bounds.width - margin;
      const after = trigger.right + margin;
      left = trigger.left + (trigger.width - bounds.width) / 2;
      if (side && side.right + margin + bounds.width <= window.innerWidth - margin) {
        left = side.right + margin;
        top = trigger.top + (trigger.height - bounds.height) / 2;
      } else if (above >= margin) top = above;
      else if (below + bounds.height <= window.innerHeight - margin) top = below;
      else if (after + bounds.width <= window.innerWidth - margin || before >= margin) {
        left = after + bounds.width <= window.innerWidth - margin ? after : before;
        top = trigger.top + (trigger.height - bounds.height) / 2;
      } else top = above;
    }
    element.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - bounds.width - margin))}px`;
    element.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - bounds.height - margin))}px`;
    if (!element.contains(document.activeElement)) {
      const checkedItem = focusChecked ? element.querySelector<HTMLButtonElement>('button[role=menuitemradio][aria-checked=true]:enabled') : null;
      (checkedItem ?? element.querySelector<HTMLButtonElement>('button:enabled'))?.focus({ preventScroll: true });
    }
  }, [x, y, anchor, sideBoundary, label, preview, actionLabels, focusChecked]);

  useEffect(() => {
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && !anchor?.contains(event.target)) close(false);
    };
    const dismissOnResize = () => close(true);
    document.addEventListener('pointerdown', dismissOutside, true);
    window.addEventListener('resize', dismissOnResize);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      window.removeEventListener('resize', dismissOnResize);
    };
  }, [anchor, close]);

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
    const navigationKey = ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key);
    const initial = !navigationKey && !event.altKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing
      && /^[\p{Letter}\p{Number}]$/u.test(event.key) ? menuInitial(event.key) : undefined;
    if (!navigationKey && !initial) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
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
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + step + items.length) % items.length].focus();
    }
  }

  const container = anchor?.closest('dialog[open]') ?? document.body;
  return createPortal(<div className="board-context-menu" ref={menu} role="menu" aria-label={label} aria-describedby={preview ? previewId : undefined}
    data-block-canvas-shortcuts={anchor && blocksCanvasShortcuts(anchor) ? true : undefined}
    onKeyDown={navigate} onBlur={event => {
      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)
        && !anchor?.contains(event.relatedTarget)) close(false);
    }} onContextMenu={event => event.preventDefault()}>
    {preview && <div id={previewId} className="board-context-menu__preview">{preview}</div>}
    {groups.map(({ label: group, occurrence, actions: items }) => {
      const buttons = items.map(action => {
        const run = () => { close(true); action.run(); };
        return <button key={action.label} type="button"
          role={action.checked === undefined ? 'menuitem' : action.checkType === 'checkbox' ? 'menuitemcheckbox' : 'menuitemradio'}
          aria-label={action.label} aria-keyshortcuts={action.shortcut}
          data-shortcut={action.shortcut ? shortcutLabel(action.shortcut) : undefined}
          aria-checked={action.checked} disabled={action.disabled} tabIndex={-1}
          className={action.danger ? 'board-context-menu__danger' : undefined}
          {...(action.captureOnPress ? bindPress(run) : { onClick: run })}>
          {action.icon}<span>{action.label}</span>
        </button>;
      });
      // An unrelated section may disappear while an action is capturing the pointer. Keep its DOM identity.
      const sectionKey = JSON.stringify([group ?? null, occurrence]);
      return group ? <div key={sectionKey} className="board-context-menu__group" role="group" aria-label={group}>{buttons}</div>
        : <Fragment key={sectionKey}>{buttons}</Fragment>;
    })}
  </div>, container);
}
