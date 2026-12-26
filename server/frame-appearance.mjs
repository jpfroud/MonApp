export const frameAppearanceProperties = ['fill', 'stroke', 'strokeWidth', 'linePattern', 'fontSize', 'frameTitleHidden'];

/** Zone que l’on crée. Les zones déjà enregistrées ne changent pas : sans taille elles gardent 14, sans `shape` leur titre reste au-dessus. */
export const newFrameStyle = Object.freeze({ shape: 'rectangle', fill: '#ffffff', fontSize: 36, fontWeight: 'bold' });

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

/** Tirets d’un contour, au plus. */
export const mostDashes = 10_000;
/** Les mêmes tirets, plus longs sur un tracé démesuré : leur nombre reste borné. `length` : longueur du tracé. */
export function boundedDash(dash, length) {
  const period = dash.reduce((sum, part) => sum + part, 0), count = length / period;
  return period > 0 && count > mostDashes ? dash.map(part => part * count / mostDashes) : dash;
}

/** `length` : tour de la zone. */
export function frameOutlineDash(pattern, strokeWidth, length) {
  if (pattern === 'dashed') return boundedDash([Math.max(5, strokeWidth * 3), Math.max(3, strokeWidth * 2)], length);
  if (pattern === 'dotted') return boundedDash([Math.max(1, strokeWidth), Math.max(4, strokeWidth * 2)], length);
  return [];
}

const titleInset = 20;
const titleTop = 16;
const coordinateLimit = 1e8;
const sizeLimit = 1e6;

function titleHeight(fontSize) {
  // Une ligne entière : sinon les jambages d’un grand titre sont rognés.
  return Math.max(fontSize + 4, Math.floor(fontSize * 1.35));
}

/** Titre à l’intérieur, en haut. `shape` le marque : l’image 856a63a accepte ce champ sur une zone et n’en fait rien. */
export function frameTitleInside(object) {
  return object.type === 'frame' && object.shape === 'rectangle';
}

/** Bas du titre d’une zone neuve, mesuré depuis son bord. */
export const newFrameTitleBottom = titleTop + titleHeight(newFrameStyle.fontSize);
/** Place à laisser en haut d’une zone neuve pour que son titre ne couvre pas ce qu’elle entoure. */
export const newFrameTitleRoom = newFrameTitleBottom + titleInset;

/**
 * Hauteur du titre au-dessus des post-it d’une grille. La grille enregistrée commence à ses post-it, comme avant ;
 * la zone que l’on voit commence plus haut.
 */
export function gridTitleBand(object) {
  return object.gridArea && !object.frameTitleHidden && frameTitleInside(object) ? titleTop + titleHeight(object.fontSize ?? 14) : 0;
}

/** Rectangle que montre une zone, bande du titre d’une grille comprise. Il reste dans les limites du tableau, même sous un titre démesuré. */
export function frameBox(object) {
  const { x, y, w, h } = object;
  const band = gridTitleBand(object);
  return band ? { x, y: Math.max(y - band, -coordinateLimit), w, h: Math.min(h + band, sizeLimit) } : { x, y, w, h };
}

/** L’objet à la place qu’on lui voit. Une grille y perd sa marque : la bande de son titre fait déjà partie du rectangle. */
export function shownFrame(object) {
  if (!gridTitleBand(object)) return object;
  const { gridArea, ...frame } = object;
  return { ...frame, ...frameBox(object) };
}

/** Haut de la place libre d’une zone : sous son titre s’il est à l’intérieur. Un titre masqué ne prend aucune place. */
export function frameContentTop(object) {
  if (!frameTitleInside(object) || object.frameTitleHidden) return object.y;
  const { y, height } = frameTitleBox(object, object.fontSize ?? 14);
  return Math.max(object.y, y + height);
}

export function frameTitleBox(object, fontSize) {
  const height = titleHeight(fontSize);
  if (!frameTitleInside(object)) return { x: object.x + 8, y: object.y - height - 4, width: Math.max(0, object.w - 16), height };
  const inset = Math.min(titleInset, object.w / 8);
  return { x: object.x + inset, y: frameBox(object).y + titleTop, width: object.w - 2 * inset, height };
}

/** Place d’une zone avec son titre, que les zones plus anciennes portent au-dessus de leur bord. */
export function titledFrameBox(object) {
  const box = frameBox(object);
  if (object.frameTitleHidden || frameTitleInside(object)) return box;
  const { y } = frameTitleBox(object, object.fontSize ?? 14);
  return { ...box, y, h: box.y + box.h - y };
}

/** Un titre tient sur une ligne : un retour à la ligne, tapé, collé ou déjà enregistré, cacherait la suite. */
export function frameTitleText(text = '') {
  return text.includes('\n') ? text.split('\n').map(line => line.trim()).filter(Boolean).join(' ') : text;
}

export function omitDefaultFrameAppearance(object) {
  if (object.type !== 'frame') return;
  if (object.frameTitleHidden === false) delete object.frameTitleHidden;
  if (object.linePattern === 'solid') delete object.linePattern;
}
