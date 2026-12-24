import { useLayoutEffect, useRef, type ClipboardEvent } from 'react';
import type { ConnectorDrop } from '../server/connected-shape.mjs';
import type { BoardObject, Point } from './model';
import './connector-drop-palette.css';
import { t } from './i18n/text.ts';

type Target = ConnectorDrop['target'];
const labels = { sticky: t('Post-it'), rect: t('Rectangle'), ellipse: t('Ellipse') };

function ignoreClipboard(event: ClipboardEvent) {
  event.stopPropagation();
  event.preventDefault();
}

function sourceChoice(source: BoardObject) {
  if (source.type === 'sticky' || source.type === 'ellipse') return source.type;
  return !source.shape || source.shape === 'rectangle' ? 'rect' : 'shape';
}

export function ConnectorDropPalette({ source, stickies, screen, canvas, close, choose }: {
  source: BoardObject;
  /** Faux quand l’animation a retiré les post-it. */
  stickies: boolean;
  screen: Point;
  canvas: HTMLCanvasElement;
  close: () => void;
  choose: (target: Target | 'free') => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const same = sourceChoice(source);
  useLayoutEffect(() => {
    const menu = panel.current!;
    const place = () => {
      const area = canvas.getBoundingClientRect();
      menu.style.maxWidth = Math.max(0, Math.min(window.innerWidth, area.width) - 16) + 'px';
      const left = screen.x + area.left - menu.offsetWidth / 2;
      const below = screen.y + area.top + 16;
      const above = screen.y + area.top - menu.offsetHeight - 16;
      const bottom = Math.min(window.innerHeight, area.bottom) - menu.offsetHeight - 8;
      menu.style.left = Math.max(area.left + 8, Math.min(left, area.right - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(area.top + 8, Math.min(bottom, below <= bottom ? below : above)) + 'px';
    };
    const outside = (event: Event) => {
      if (event.target instanceof Node && event.target !== canvas && !menu.contains(event.target)) close();
    };
    // Chromium can suppress the click immediately after a touch drag. Consume a tap only on its original button.
    function tap(event: TouchEvent) {
      if (event.touches.length || event.changedTouches.length !== 1 || !(event.target instanceof Element)) return;
      const button = event.target.closest('button');
      const point = event.changedTouches[0];
      if (!button?.contains(document.elementFromPoint(point.clientX, point.clientY))) return;
      event.preventDefault();
      button.click();
    }
    menu.addEventListener('touchend', tap, { passive: false });
    menu.showPopover();
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    observer.observe(canvas);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    window.addEventListener('blur', close);
    return () => {
      observer.disconnect();
      menu.removeEventListener('touchend', tap);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      window.removeEventListener('blur', close);
      if (menu.contains(document.activeElement)) canvas.focus({ preventScroll: true });
      menu.hidePopover();
    };
  }, [canvas, close, screen]);
  return <div ref={panel} popover="manual" className="connector-drop" role="group" aria-label={t('Prolonger la liaison')}
    onCopy={ignoreClipboard} onCut={ignoreClipboard} onPaste={ignoreClipboard}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'Backspace' || event.key === 'Delete'
        || (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') event.preventDefault();
    }}
    onMouseDown={event => event.preventDefault()}>
    {(stickies || same !== 'sticky') && <button type="button" onClick={() => choose('same')} title={t('Reprendre les dimensions et le style de l’objet de départ')}>
      <span aria-hidden="true" data-kind={same} style={{ background: source.fill ?? source.color,
        borderColor: source.stroke, borderRadius: source.shape === 'ellipse' ? '50%' : undefined }}/>
      {same === 'shape' ? t('Même forme') : labels[same]}
    </button>}
    {(['sticky', 'rect', 'ellipse'] as const).filter(type => type !== same && (stickies || type !== 'sticky')).map(type =>
      <button key={type} type="button" onClick={() => choose(type)}>
        <span aria-hidden="true" data-kind={type}/>{labels[type]}
      </button>)}
    <button type="button" onClick={() => choose('free')}>{t('Garder libre')}</button>
    <button type="button" aria-label={t('Abandonner la liaison')} title={t('Abandonner la liaison (Échap)')}
      onClick={() => { close(); canvas.focus({ preventScroll: true }); }}>×</button>
  </div>;
}
