import { invalid } from './validation.mjs';

export function gridCutDependencies(object) {
  const condition = object.prototypeBranch;
  const dependencies = [object.frameParentId, object.mindMapParentId, object.prototypeTargetId, object.cardMirrorOf,
    condition?.checkboxId, condition?.andCheckboxId, condition?.checkedTargetId, condition?.uncheckedTargetId];
  if (object.cardDependency) dependencies.push(object.fromId, object.toId);
  return dependencies.filter(id => id != null);
}

export function orderGridCutObjects(objects, { allowExternalFrames = false } = {}) {
  const byId = new Map(objects.map(object => [object.id, object]));
  if (byId.size !== objects.length) throw invalid('La sélection contient des identifiants en double.');
  const visiting = new Set();
  const included = new Set();
  const ordered = [];

  function include(object) {
    if (included.has(object.id)) return;
    if (visiting.has(object.id)) throw invalid('La sélection contient des dépendances circulaires que la coupe ne peut pas rétablir.');
    if (!allowExternalFrames && object.frameParentId != null && !byId.has(object.frameParentId)) {
      throw invalid('Sélectionnez aussi la zone parente des objets à couper.');
    }
    visiting.add(object.id);
    for (const id of gridCutDependencies(object)) {
      const dependency = byId.get(id);
      if (dependency) include(dependency);
    }
    visiting.delete(object.id);
    included.add(object.id);
    ordered.push(object);
  }

  for (const object of objects) include(object);
  return ordered;
}
