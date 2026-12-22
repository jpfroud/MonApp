export const frameAppearanceProperties = ['fill', 'stroke', 'strokeWidth', 'linePattern', 'fontSize', 'frameTitleHidden'];

/** Titre d’une zone que l’on crée. Les zones déjà enregistrées sans taille gardent 14. */
export const newFrameTitle = Object.freeze({ fontSize: 24, fontWeight: 'bold' });

export function frameAppearance(object) {
  return {
    fill: object.fill ?? '#ffffffc9',
    stroke: object.stroke ?? (object.gridArea ? '#78b8b2' : '#cfd2e4'),
    strokeWidth: object.strokeWidth ?? 1,
    linePattern: object.linePattern ?? 'solid',
    fontSize: object.fontSize ?? 14,
    frameTitleHidden: object.frameTitleHidden === true,
  };
}

export function frameOutlineDash(pattern, strokeWidth) {
  if (pattern === 'dashed') return [Math.max(5, strokeWidth * 3), Math.max(3, strokeWidth * 2)];
  if (pattern === 'dotted') return [Math.max(1, strokeWidth), Math.max(4, strokeWidth * 2)];
  return [];
}

export function frameTitleBox(object, fontSize) {
  // Une ligne entière : sinon les jambages d’un grand titre sont rognés.
  const height = Math.max(fontSize + 4, Math.floor(fontSize * 1.35));
  return { x: object.x + 8, y: object.y - height - 4, width: Math.max(0, object.w - 16), height };
}

/** Un titre tient sur une ligne : un retour à la ligne, tapé, collé ou déjà enregistré, cacherait la suite. */
export function frameTitleText(text = '') {
  return text.includes('\n') ? text.replace(/^\s*\n\s*|\s*\n\s*$/gu, '').replace(/\s*\n\s*/gu, ' ') : text;
}

export function omitDefaultFrameAppearance(object) {
  if (object.type !== 'frame') return;
  if (object.frameTitleHidden === false) delete object.frameTitleHidden;
  if (object.linePattern === 'solid') delete object.linePattern;
}
