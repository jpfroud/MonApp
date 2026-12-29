type Field = Pick<HTMLTextAreaElement, 'value' | 'selectionStart' | 'selectionEnd'>;

/**
 * « * » puis une espace en début de ligne devient une puce. Elle s’écrit dans le texte même de la cellule :
 * un export CSV, Excel ou une page plus ancienne la montrent aussi.
 */
export function bulletTyped({ value, selectionStart: caret, selectionEnd }: Field) {
  if (caret !== selectionEnd || value.slice(caret - 2, caret) !== '* ' || caret > 2 && value[caret - 3] !== '\n') return;
  return { value: `${value.slice(0, caret - 2)}• ${value.slice(caret)}`, caret };
}

/** Entrée dans une liste : une puce de plus, ou la fin de la liste sur une puce vide. */
export function nextBullet({ value, selectionStart: start, selectionEnd: end }: Field) {
  const line = value.lastIndexOf('\n', start - 1) + 1, stop = value.indexOf('\n', start), whole = value.slice(line, stop < 0 ? undefined : stop);
  if (!whole.startsWith('• ') || start < line + 2) return;
  return whole.trim() === '•' ? { start: line, end: line + whole.length, text: '' } : { start, end, text: '\n• ' };
}
