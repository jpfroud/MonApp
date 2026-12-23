/** Alt + = ramène le clavier sur le tableau. */
export function isBackToBoard(event: KeyboardEvent) {
  return event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.isComposing
    && !event.getModifierState('AltGraph') && (event.key === '=' || event.code === 'Equal');
}
