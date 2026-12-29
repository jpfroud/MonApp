// An admission may share only the store's immutable scene array, never its user-specific envelope.
const maxSceneBytes = 6 * 1024 * 1024;
const maxCachedScenes = 4;

function createSceneEncoder() {
  let sceneCache = new WeakMap();
  let cachedScenes = 0;

  return function encodeScene(objects) {
    let scene = sceneCache.get(objects);
    if (scene === undefined) {
      scene = JSON.stringify(objects);
      if (scene.length <= maxSceneBytes && Buffer.byteLength(scene) <= maxSceneBytes) {
        if (cachedScenes === maxCachedScenes) {
          sceneCache = new WeakMap();
          cachedScenes = 0;
        }
        sceneCache.set(objects, scene);
        cachedScenes += 1;
      }
    }
    return scene;
  };
}
export const encodeLiveScene = createSceneEncoder();

/**
 * Le même contenu complet, sans recopier la scène : ses octets, encodés une fois, servent à toutes les pages qui arrivent. Rend les
 * morceaux d’un seul message : l’enveloppe propre à la page, la scène commune, la fin.
 */
export function snapshotParts(metadata, scene) {
  return [JSON.stringify(metadata).slice(0, -1) + ',"objects":', scene, '}'];
}

export function createLiveSnapshotEncoder() {
  const encodeScene = createSceneEncoder();

  /** `encoded` : les objets déjà encodés par un poste (live-opening.mjs), à la place de `snapshot.objects`. */
  return function encodeLiveSnapshot(snapshot, encoded) {
    const { objects, ...metadata } = snapshot;
    if (encoded === undefined && !Array.isArray(objects)) return JSON.stringify(snapshot);
    const scene = encoded ?? encodeScene(objects);

    // Only the fixed top-level key is assembled here. Both JSON fragments are encoded by JSON.stringify.
    const envelope = JSON.stringify(metadata);
    const separator = envelope === '{}' ? '' : ',';
    return envelope.slice(0, -1) + separator + '"objects":' + scene + '}';
  };
}
