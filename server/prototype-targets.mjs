import { canBePrototypeHotspot, invalid, isPrototypeBranch, prototypeCheckboxLabel, RequestError, validatePrototypeBranchMode,
  validatePrototypeControl } from './validation.mjs';

export { canBePrototypeHotspot };

export function prototypeTargetUnavailable() {
  return new RequestError(409, 'prototype_target_unavailable', 'L’écran choisi n’est plus présent sur ce tableau.');
}

export function prototypeBranchUnavailable() {
  return new RequestError(409, 'prototype_branch_unavailable', 'Une case ou un écran de cette condition n’est plus disponible sur ce tableau.');
}

export function prototypeBranchAvailable(branch, byId, { allowMissing = false } = {}) {
  const checkboxAvailable = id => {
    const control = byId(id);
    return control ? prototypeCheckboxLabel(control) !== null : allowMissing;
  };
  const checked = byId(branch.checkedTargetId);
  const unchecked = byId(branch.uncheckedTargetId);
  return checkboxAvailable(branch.checkboxId)
    && (branch.andCheckboxId === undefined || checkboxAvailable(branch.andCheckboxId))
    && (checked ? checked.type === 'frame' : allowMissing)
    && (unchecked ? unchecked.type === 'frame' : allowMissing);
}

export function detachUnavailablePrototypeBranch(object, byId) {
  if (object.prototypeBranch == null || (isPrototypeBranch(object.prototypeBranch) && canBePrototypeHotspot(object)
    && object.prototypeControl === undefined && object.prototypeTargetId == null && prototypeBranchAvailable(object.prototypeBranch, byId))) return object;
  const { prototypeBranch, prototypeTargetId, ...detached } = object;
  return detached;
}

export function validatePrototypeTarget(source, target) {
  if (!canBePrototypeHotspot(source)) throw invalid('Cet objet ne peut pas servir d’interaction de prototype.');
  if (source.prototypeControl !== undefined) throw invalid('Une case interactive ne peut pas ouvrir un autre écran.');
  if (!target || target.type !== 'frame') throw prototypeTargetUnavailable();
}

export function validatePrototypeArchive(objects, { allowMissingBranches = true } = {}) {
  if (!objects.some(object => object.prototypeTargetId !== undefined || object.prototypeBranch != null || Object.hasOwn(object, 'prototypeControl'))) return;
  const targets = new Map(objects.map(object => [object.id, object]));
  for (const object of objects) {
    validatePrototypeControl(object);
    validatePrototypeBranchMode(object);
    if (object.prototypeBranch != null
      && !prototypeBranchAvailable(object.prototypeBranch, id => targets.get(id), { allowMissing: allowMissingBranches })) {
      throw invalid('Condition de prototype invalide dans ce tableau.');
    }
    if (object.prototypeTargetId === undefined) continue;
    const target = targets.get(object.prototypeTargetId);
    if (!canBePrototypeHotspot(object) || (target && target.type !== 'frame')) throw invalid('Interaction de prototype invalide dans ce tableau.');
  }
}
