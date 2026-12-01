// An admission may share only the store's immutable scene array, never its user-specific envelope.
const maxSceneBytes = 6 * 1024 * 1024;
const maxCachedScenes = 4;

export function createLiveSnapshotEncoder() {
  let sceneCache = new WeakMap();
  let cachedScenes = 0;

  return function encodeLiveSnapshot(snapshot) {
    const { objects, ...metadata } = snapshot;
    if (!Array.isArray(objects)) return JSON.stringify(snapshot);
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

    // Only the fixed top-level key is assembled here. Both JSON fragments are encoded by JSON.stringify.
    const envelope = JSON.stringify(metadata);
    const separator = envelope === '{}' ? '' : ',';
    return envelope.slice(0, -1) + separator + '"objects":' + scene + '}';
  };
}
