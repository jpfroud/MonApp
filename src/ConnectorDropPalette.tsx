import { useLayoutEffect, useRef, type ClipboardEvent } from 'react';
import { navigateByPlace } from './board-shell/grid-navigation';
import ShapeIcon from './board-shell/ShapeIcon';
import { linkedShapes, linkedStickies, plainShapes, type LinkedChoice } from './linked-choices';
import type { BoardObject, DrawnShape, Point, Tool } from './model';
import './connector-drop-palette.css';
import { t } from './i18n/text.ts';

const plainSizes = { rect: { shape: 'rectangle', w: 184, h: 104 }, ellipse: { shape: 'ellipse', w: 1, h: 1 } } as const;

function ignoreClipboard(event: ClipboardEvent) {
  event.stopPropagation();
  event.preventDefault();
}

/** Dessin de l’objet de départ : sa forme, sinon le cadre de ses proportions. */
const sourceShape = ({ type, shape }: BoardObject) => (type === 'ellipse' ? 'ellipse' : type === 'rect' && shape || 'rectangle') as DrawnShape;

export function ConnectorDropPalette({ source, allows = () => true, more, figures = false, screen, canvas, close, choose }: {
  source: BoardObject;
  /** Outils que l’animation laisse aux participants. */
  allows?: (tool: Tool) => boolean;
  /** Tous les formats de post-it et toutes les formes ; sinon, les trois que connaît la commande du serveur. */
  more: boolean;
  figures?: boolean;
  screen: Point;
  canvas: HTMLCanvasElement;
  close: () => void;
  choose: (target: LinkedChoice | 'free') => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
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
    const grid = menu.querySelector('.connector-drop__grid')!;
    let touch: { x: number; y: number; scrolled: number } | undefined;
    function press(event: TouchEvent) {
      const [point] = event.touches;
      touch = event.touches.length === 1 ? { x: point.clientX, y: point.clientY, scrolled: grid.scrollTop } : undefined;
    }
    // Chromium can suppress the click immediately after a touch drag. Consume a tap only on its original button.
    function tap(event: TouchEvent) {
      if (event.touches.length || event.changedTouches.length !== 1 || !(event.target instanceof Element)) return;
      const button = event.target.closest('button');
      const point = event.changedTouches[0];
      // Faire défiler les formes n’en choisit aucune.
      if (!touch || touch.scrolled !== grid.scrollTop || Math.hypot(point.clientX - touch.x, point.clientY - touch.y) > 10) return;
      if (!button?.contains(document.elementFromPoint(point.clientX, point.clientY))) return;
      event.preventDefault();
      button.click();
    }
    menu.addEventListener('touchstart', press, { passive: true });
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
      menu.removeEventListener('touchstart', press);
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
    {allows(source.type as Tool) && <button type="button" className="connector-drop__same" onClick={() => choose('same')} title={t('Reprendre les dimensions et le style de l’objet de départ')}>
      <span aria-hidden="true" data-kind={source.type === 'sticky' ? 'sticky' : undefined} style={source.type === 'sticky' ? { background: source.color,
        borderRadius: source.shape === 'ellipse' ? '50%' : undefined } : undefined}>
        {source.type !== 'sticky' && <ShapeIcon shape={sourceShape(source)} w={source.w} h={source.h}/>}</span>
      {t('Même objet')}
    </button>}
    <div className="connector-drop__grid" onKeyDown={navigateByPlace}>
      {allows('sticky') && linkedStickies.filter(([kind]) => more || kind === 'sticky').map(([kind, label]) =>
        <button key={kind} type="button" aria-label={label} title={label} onClick={() => choose(kind)}><span aria-hidden="true" data-kind={kind}/></button>)}
      {plainShapes.filter(([kind]) => allows(kind)).map(([kind, label]) => <button key={kind} type="button" aria-label={label} title={label} onClick={() => choose(kind)}>
        <ShapeIcon {...plainSizes[kind]}/></button>)}
      {more && allows('rect') && linkedShapes(figures).map(choice => <button key={choice.shape} type="button" aria-label={choice.label} title={choice.label} onClick={() => choose(choice)}>
        <ShapeIcon shape={choice.shape} w={choice.w} h={choice.h}/></button>)}
    </div>
    <div className="connector-drop__end"><button type="button" onClick={() => choose('free')}>{t('Garder libre')}</button>
    <button type="button" aria-label={t('Abandonner la liaison')} title={t('Abandonner la liaison (Échap)')}
      onClick={() => { close(); canvas.focus({ preventScroll: true }); }}>×</button></div>
  </div>;
}
