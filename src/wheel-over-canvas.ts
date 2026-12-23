/** Champs et tableaux posés sur le canevas : la molette y fait avancer le tableau, comme à côté. */
const boardContent = '.monapp-canvas__editor, .table-cells, .dynamic-table';

/** Un champ ou une liste qui peut encore défiler dans ce sens garde la molette. */
function scrolls(from: Element, root: Element, { deltaX, deltaY }: WheelEvent) {
  for (let element: Element | null = from; element && element !== root; element = element.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(element);
    const room = (overflow: string, delta: number, at: number, size: number, shown: number) => delta !== 0 && /auto|scroll/u.test(overflow)
      && (delta < 0 ? at > 1 : at + shown < size - 1);
    if (room(overflowY, deltaY, element.scrollTop, element.scrollHeight, element.clientHeight)
      || room(overflowX, deltaX, element.scrollLeft, element.scrollWidth, element.clientWidth)) return true;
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
  root.addEventListener('wheel', forward, { passive: false });
  return () => root.removeEventListener('wheel', forward);
}
