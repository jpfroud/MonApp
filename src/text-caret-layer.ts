type Box = { x: number; y: number; width: number; height: number };

function place(element: HTMLElement, { x, y, width, height }: Box) {
  const transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
  const moved = element.style.transform !== transform;
  if (moved) element.style.transform = transform;
  const size = [`${width.toFixed(2)}px`, `${height.toFixed(2)}px`];
  if (element.style.width !== size[0]) element.style.width = size[0];
  if (element.style.height !== size[1]) element.style.height = size[1];
  return moved;
}

/** Curseur et passage sélectionné d’un texte que le canevas peint avec sa mise en forme. */
export function paintTextCaret(layer: HTMLElement, passage: readonly Box[], caret: { x: number; y: number; height: number } | undefined, ink: string) {
  let cursor = layer.querySelector<HTMLElement>('i');
  if (!cursor) {
    cursor = layer.ownerDocument.createElement('i');
    layer.append(cursor);
  }
  cursor.hidden = !caret;
  if (caret) {
    if (cursor.style.backgroundColor !== ink) cursor.style.backgroundColor = ink;
    // Le curseur reste plein pendant la frappe, puis reprend son clignotement.
    if (place(cursor, { ...caret, width: Math.max(1, Math.min(2, caret.height / 16)) })) {
      for (const blink of cursor.getAnimations()) blink.currentTime = 0;
    }
  }
  const marks = layer.querySelectorAll<HTMLElement>('b');
  for (let index = marks.length; index > passage.length; index -= 1) marks[index - 1].remove();
  passage.forEach((box, index) => {
    let mark = marks[index];
    if (!mark) {
      mark = layer.ownerDocument.createElement('b');
      layer.append(mark);
    }
    place(mark, box);
  });
}
