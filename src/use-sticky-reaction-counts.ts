import { useLayoutEffect, useRef, useState } from 'react';
import type { StickyReactionCountMessage, StickyReactionCounts } from './model';

const emptyCounts: StickyReactionCounts = new Map();
const requestInterval = 180;
/** Une grande vue coûte plus au serveur : pendant une rafale de réactions, chaque page la relit moins souvent. */
const wideView = 120, wideInterval = 1000;
type View = { select: (objectIds: readonly string[]) => void; observe: (revision: number) => void; retire: (id: string, revision: number) => void };

export function useStickyReactionCounts(connection: WebSocket | null, role: string, revision: number | undefined) {
  const viewer = useRef<View | undefined>(undefined);
  const [snapshot, setSnapshot] = useState<{ connection: WebSocket; role: string; counts: StickyReactionCounts }>();
  const counts = snapshot?.connection === connection && snapshot?.role === role ? snapshot.counts : emptyCounts;
  useLayoutEffect(() => {
    setSnapshot(undefined);
    if (!connection) return;
    let active = true;
    let observedRevision: number | undefined;
    let replacedAt = -1;
    let target: readonly string[] = [];
    let lastSentAt = -Infinity;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let requested: { watchId: string; objectIds: Set<string> } | undefined;
    let subscribed = false;
    const publish = (next: StickyReactionCounts) => setSnapshot({ connection, role, counts: next });
    const send = (objectIds: readonly string[]) => {
      if (connection.readyState !== WebSocket.OPEN || observedRevision === undefined) return;
      const watchId = crypto.randomUUID();
      requested = { watchId, objectIds: new Set(objectIds) };
      subscribed = objectIds.length > 0;
      lastSentAt = performance.now();
      connection.send(JSON.stringify({ type: 'sticky-reaction-counts-watch', watchId, objectIds, observedRevision }));
    };
    const schedule = (minimumDelay = 0, interval = requestInterval) => {
      if (timer !== undefined || !active) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (active && observedRevision !== undefined && observedRevision >= replacedAt) send(target);
      }, Math.max(minimumDelay, lastSentAt + interval - performance.now()));
    };
    function receive(event: MessageEvent) {
      if (!active || typeof event.data !== 'string' || !event.data.startsWith('{"type":"sticky-reaction-counts')) return;
      try {
        const message = JSON.parse(event.data) as StickyReactionCountMessage;
        if (!requested || message.watchId !== requested.watchId) return;
        if (message.type === 'sticky-reaction-counts-changed') {
          schedule(0, target.length > wideView ? wideInterval : requestInterval);
        } else if (message.type === 'sticky-reaction-counts-retry') {
          schedule(requestInterval);
        } else if (message.type === 'sticky-reaction-counts' && Array.isArray(message.notes)) {
          const observed = requested.objectIds;
          publish(new Map(message.notes.filter(note => observed.has(note.objectId)).map(note => [note.objectId, note.reactions])));
        }
      } catch { /* An incomplete response has no effect on the board. */ }
    }
    function closed() {
      active = false;
      clearTimeout(timer);
      setSnapshot(undefined);
    }
    viewer.current = {
      observe(revision) {
        observedRevision = revision;
        if (replacedAt >= 0 && revision >= replacedAt) {
          replacedAt = -1;
          schedule();
        }
      },
      select(objectIds) {
        if (objectIds.length === target.length && objectIds.every((id, index) => id === target[index])) return;
        target = objectIds;
        requested = undefined;
        setSnapshot(current => {
          if (!current || current.connection !== connection || current.role !== role || !current.counts.size) return current;
          const retained = new Map([...current.counts].filter(([id]) => objectIds.includes(id)));
          return retained.size === current.counts.size ? current : { ...current, counts: retained };
        });
        // Une vue qui change n’attend pas la fin de la rafale.
        clearTimeout(timer);
        timer = undefined;
        schedule();
      },
      retire(id, revision) {
        if (!target.includes(id)) return;
        replacedAt = Math.max(replacedAt, revision);
        requested = undefined;
        setSnapshot(current => {
          if (!current || current.connection !== connection || current.role !== role || !current.counts.has(id)) return current;
          const retained = new Map(current.counts);
          retained.delete(id);
          return { ...current, counts: retained };
        });
      },
    };
    connection.addEventListener('message', receive);
    connection.addEventListener('close', closed);
    return () => {
      active = false;
      viewer.current = undefined;
      clearTimeout(timer);
      connection.removeEventListener('message', receive);
      connection.removeEventListener('close', closed);
      if (subscribed) send([]);
    };
  }, [connection, role]);
  useLayoutEffect(() => {
    if (revision !== undefined) viewer.current?.observe(revision);
  }, [connection, role, revision]);
  return { counts, viewer };
}
