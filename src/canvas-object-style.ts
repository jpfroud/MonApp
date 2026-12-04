import type { BoardObject } from './model';

export const canvasInk = '#29263d';

export function colorInput(value: string | undefined, fallback: string) {
  return value && /^#[\da-f]{6}([\da-f]{2})?$/i.test(value) ? value.slice(0, 7) : fallback;
}

export function textStyle(object: BoardObject, bpmn = false) {
  const fontSize = object.fontSize ?? (object.type === 'text' ? 23 : object.type === 'frame' ? 14 : 17);
  const padding = object.type === 'text' ? 2 : object.type === 'frame' ? 8 : 15;
  const fontWeight = object.fontWeight === 'bold' ? 700 : object.type === 'frame' ? 650 : 550;
  const fontStyle = object.fontStyle ?? 'normal';
  const textAlign = object.textAlign ?? (bpmn || object.type === 'sticky' ? 'center' : 'left');
  const textColor = object.textColor ?? (object.type === 'text' ? object.color ?? canvasInk : object.type === 'frame' ? '#676581' : canvasInk);
  return { fontSize, padding, fontWeight, fontStyle, textAlign, textColor };
}

export function renderedLabelColor(object: BoardObject, textColor: string, surfaceInk?: string) {
  return surfaceInk && !object.textColor && !object.color ? surfaceInk : textColor;
}

export function objectBodyFill(object: BoardObject) {
  return object.fill ?? (object.type === 'sticky' ? object.color ?? '#fff1a5' : object.type === 'frame' ? '#ffffffc9' : '#fff');
}

export function orderObjects(a: BoardObject, b: BoardObject) {
  if (a.type === 'frame' && b.type !== 'frame') return -1;
  if (b.type === 'frame' && a.type !== 'frame') return 1;
  return (a.layer ?? 0) - (b.layer ?? 0);
}
