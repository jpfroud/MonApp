import { loadIconPaths } from '../../server/icons/shards.mjs';

const paths = new Map<string, string>();
const requests = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

/** Tracé d’une icône, ou `undefined` tant que son lot n’est pas chargé. */
export const iconPath = (id: string) => paths.get(id);

/** Charge une fois les tracés des icônes courantes ou d’une catégorie. Un échec se retente au prochain appel. */
export function loadPaths(shard: string) {
  const known = requests.get(shard);
  if (known) return known;
  const request = loadIconPaths(shard).then(loaded => {
    for (const [id, path] of Object.entries(loaded)) paths.set(id, path);
    for (const listener of listeners) listener();
  }).catch((error: unknown) => {
    requests.delete(shard);
    throw error;
  });
  requests.set(shard, request);
  return request;
}

export function onPathsLoaded(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const loadedPaths = () => paths.size;
