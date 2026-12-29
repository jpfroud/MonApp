/** Alt + = ramène le clavier sur le tableau. Sur un clavier suisse, « = » demande Maj. */
export function isBackToBoard(event: KeyboardEvent) {
  return event.altKey && !event.ctrlKey && !event.metaKey && !event.isComposing
    && !event.getModifierState('AltGraph') && (event.key === '=' || event.code === 'Equal' && !event.shiftKey);
}
