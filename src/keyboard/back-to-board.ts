/** Alt + = ramène le clavier sur le tableau, d’où que l’on soit. */
export function isBackToBoard(event: KeyboardEvent) {
  return event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.isComposing
    && !event.getModifierState('AltGraph') && (event.key === '=' || event.code === 'Equal');
}
