import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './board-context-menu.css';

export type BoardContextAction = {
  label: string;
  icon: ReactNode;
  run: () => void;
  danger?: boolean;
};

type BoardContextMenuPosition = { x: number; y: number; anchor?: undefined }
  | { anchor: HTMLButtonElement; x?: undefined; y?: undefined };

export default function BoardContextMenu({ x, y, anchor, label, actions, close }: BoardContextMenuPosition & {
  label: string;
  actions: BoardContextAction[];
  close: (restoreFocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const actionLabels = actions.map(action => action.label).join('\n');

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const margin = 8;
    const bounds = element.getBoundingClientRect();
    const trigger = anchor?.getBoundingClientRect();
    const left = trigger ? trigger.left + (trigger.width - bounds.width) / 2 : x ?? margin;
    const top = trigger ? trigger.top - bounds.height - margin : y ?? margin;
    element.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - bounds.width - margin))}px`;
    element.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - bounds.height - margin))}px`;
    if (!element.contains(document.activeElement)) {
      element.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    }
  }, [x, y, anchor, label, actionLabels]);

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
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      close(true);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = Array.from(event.currentTarget.querySelectorAll('button'));
    if (!items.length) return;
    event.preventDefault();
    const index = items.findIndex(item => item === document.activeElement);
    if (event.key === 'Home') items[0].focus();
    else if (event.key === 'End') items[items.length - 1].focus();
    else {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + step + items.length) % items.length].focus();
    }
  }

  return createPortal(<div className="board-context-menu" ref={menu} role="menu" aria-label={label}
    onKeyDown={navigate} onBlur={event => {
      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)
        && !anchor?.contains(event.relatedTarget)) close(false);
    }} onContextMenu={event => event.preventDefault()}>
    {actions.map(action => <button key={action.label} type="button" role="menuitem" tabIndex={-1}
      className={action.danger ? 'board-context-menu__danger' : undefined}
      onClick={() => { close(true); action.run(); }}>
      {action.icon}<span>{action.label}</span>
    </button>)}
  </div>, document.body);
}
