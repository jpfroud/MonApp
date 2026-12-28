/**
 * Chaque page tient un verrou du navigateur tant qu’elle vit. Quand elle disparaît avec des écritures en attente, une autre page ouverte sur le
 * même tableau, par le même compte, reçoit son nom et reprend sa file au lieu d’attendre un rechargement.
 */
export function watchTabs({ userId, boardId, tab, gone }: { userId: string; boardId: string; tab: string; gone: (tab: string) => Promise<void> }) {
  if (!globalThis.navigator?.locks || !globalThis.BroadcastChannel) return () => {};
  const { locks } = navigator;
  const prefix = `canevif-file:${userId}:${boardId}:`;
  const stopped = new AbortController();
  const watched = new Set([tab]);
  const channel = new BroadcastChannel(prefix);
  const watch = (other: string) => {
    if (watched.has(other) || stopped.signal.aborted) return;
    watched.add(other);
    // Accordé quand l’autre page a disparu. Plusieurs pages attendent : la première reprend la file, les suivantes la trouvent prise.
    locks.request(prefix + other, { signal: stopped.signal }, () => stopped.signal.aborted ? undefined : gone(other)).catch(() => {});
  };
  channel.onmessage = ({ data }) => { if (typeof data === 'string') watch(data); };
  locks.request(prefix + tab, async () => {
    if (stopped.signal.aborted) return;
    channel.postMessage(tab);
    void locks.query().then(({ held }) => { for (const { name } of held ?? []) if (name?.startsWith(prefix)) watch(name.slice(prefix.length)); }, () => {});
    await new Promise(resolve => stopped.signal.addEventListener('abort', resolve, { once: true }));
  }).catch(() => {});
  return () => { stopped.abort(); channel.close(); };
}
