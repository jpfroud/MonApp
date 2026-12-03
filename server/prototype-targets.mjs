import { invalid, RequestError, validatePrototypeControl } from './validation.mjs';

const hotspotTypes = new Set(['sticky', 'rect', 'ellipse', 'text', 'image', 'card', 'table', 'code', 'document', 'chart']);

export function canBePrototypeHotspot(object) {
  return hotspotTypes.has(object.type);
}

export function prototypeTargetUnavailable() {
  return new RequestError(409, 'prototype_target_unavailable', 'L’écran choisi n’est plus présent sur ce tableau.');
}

export function validatePrototypeTarget(source, target) {
  if (!canBePrototypeHotspot(source)) throw invalid('Cet objet ne peut pas servir d’interaction de prototype.');
  if (source.prototypeControl !== undefined) throw invalid('Une case interactive ne peut pas ouvrir un autre écran.');
  if (!target || target.type !== 'frame') throw prototypeTargetUnavailable();
}

export function validatePrototypeArchive(objects) {
  if (!objects.some(object => object.prototypeTargetId !== undefined || Object.hasOwn(object, 'prototypeControl'))) return;
  const targets = new Map(objects.map(object => [object.id, object]));
  for (const object of objects) {
    validatePrototypeControl(object);
    if (object.prototypeTargetId === undefined) continue;
    const target = targets.get(object.prototypeTargetId);
    if (!canBePrototypeHotspot(object) || (target && target.type !== 'frame')) throw invalid('Interaction de prototype invalide dans ce tableau.');
  }
}
