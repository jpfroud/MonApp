/** Champs et tableaux posés sur le canevas : la molette y fait avancer le tableau, comme à côté. */
const boardContent = '.canevif-canvas__editor, .table-cells, .dynamic-table, .table-tools__line';

/** Un champ ou une liste qui défile garde la molette, même arrivé au bout. */
function scrolls(from: Element, root: Element, event: WheelEvent) {
  // Firefox ne compte en lignes que si ce mode est lu avant les distances.
  if (event.deltaMode < 0) return false;
  const { deltaX, deltaY } = event;
  for (let element: Element | null = from; element && element !== root; element = element.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(element);
    const room = (overflow: string, delta: number, size: number, shown: number) => delta !== 0 && /auto|scroll/u.test(overflow) && size > shown + 1;
    if (room(overflowY, deltaY, element.scrollHeight, element.clientHeight)
      || room(overflowX, deltaX, element.scrollWidth, element.clientWidth)) return true;
  }
  return false;
}

/**
 * Rend au canevas la molette tournée sur ce qui le couvre. Avec Ctrl, sans cela, c’est la page entière que le navigateur agrandirait.
 * Rend la fonction qui arrête.
 */
export function forwardWheel(canvas: HTMLCanvasElement) {
  const root = canvas.parentElement!;
  const forward = (event: WheelEvent) => {
    if (event.defaultPrevented || !(event.target instanceof Element) || event.target === canvas) return;
    if (!event.ctrlKey && !event.metaKey && (!event.target.closest(boardContent) || scrolls(event.target, root, event))) return;
    event.preventDefault();
    canvas.dispatchEvent(new WheelEvent('wheel', event));
  };
  // Sur une barre ou un volet, à côté du canevas, le zoom reste celui du tableau ; une fenêtre ouverte garde le sien.
  const zoom = (event: WheelEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.target instanceof Element && !event.target.closest('dialog, [aria-modal="true"]')) forward(event);
  };
  const app = root.closest<HTMLElement>('.board-app');
  root.addEventListener('wheel', forward, { passive: false });
  app?.addEventListener('wheel', zoom, { passive: false });
  return () => { root.removeEventListener('wheel', forward); app?.removeEventListener('wheel', zoom); };
}
