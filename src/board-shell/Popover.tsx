import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './popover.css';

const margin = 8;

/** Petite fenêtre non bloquante rattachée à un bouton ; Échap ou un clic ailleurs la referme. */
export default function Popover({ anchor, label, align = 'center', className, passive, close, children }: {
  anchor: HTMLElement;
  label: string;
  align?: 'start' | 'center' | 'end';
  className?: string;
  /** Ouverte au survol : le focus reste où il était. */
  passive?: boolean;
  close: (restoreFocus: boolean) => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const place = () => {
      const trigger = anchor.getBoundingClientRect();
      const { width, height } = element.getBoundingClientRect();
      const left = align === 'start' ? trigger.left : align === 'end' ? trigger.right - width : trigger.left + (trigger.width - width) / 2;
      const above = trigger.top - height - margin;
      const top = trigger.top > window.innerHeight / 2 && above >= margin ? above : trigger.bottom + margin;
      element.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - width - margin))}px`;
      element.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - height - margin))}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener('resize', place);
    if (!passive && !element.contains(document.activeElement)) {
      (element.querySelector<HTMLElement>('[data-initial-focus]:enabled') ?? element.querySelector<HTMLElement>('input:enabled, button:enabled') ?? element).focus({ preventScroll: true });
    }
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [anchor, align, passive]);

  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !anchor.contains(event.target)) close(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    // Ouverte au survol, elle n’a pas le clavier : Échap la ferme quand même, et ne ferme qu’elle.
    const escape = (event: KeyboardEvent) => {
      if (!passive || event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close(false);
    };
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [anchor, close, passive]);

  return createPortal(<div ref={panel} role="dialog" aria-label={label} tabIndex={-1} className={`board-popover${className ? ` ${className}` : ''}`}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
      event.preventDefault();
      close(true);
    }}>{children}</div>, anchor.closest('dialog[open]')
    // Un tableau en plein écran n’affiche que son contenu : la fenêtre doit y naître.
    ?? (document.fullscreenElement?.contains(anchor) ? document.fullscreenElement : document.body));
}
