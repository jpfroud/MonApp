import { useEffect, useRef, useState } from 'react';

export interface VisitorLiveConnection {
  linkId: string;
  scope: string;
  epoch: symbol;
  revision: number;
  writable: boolean;
  participants: number;
}

interface VisitorLiveNotice {
  type: 'ready' | 'board-changed';
  scope?: string;
  revision: number;
  writable: boolean;
  participants: number;
}

function noticeMessage(input: unknown): input is VisitorLiveNotice {
  if (!input || typeof input !== 'object') return false;
  const { type, scope, revision, writable, participants } = input as Partial<VisitorLiveNotice>;
  return (type === 'ready' || type === 'board-changed') && (type !== 'ready' || typeof scope === 'string' && scope.length > 0)
    && Number.isSafeInteger(revision) && typeof writable === 'boolean' && Number.isSafeInteger(participants);
}

export function useVisitorLive(linkId: string | undefined, refresh: () => void, ended: () => void) {
  const [connection, setConnection] = useState<VisitorLiveConnection | null>(null);
  const readyEpoch = useRef<symbol | undefined>(undefined);

  useEffect(() => {
    if (!linkId) return;
    const pinnedLink = linkId;
    let active = true;
    let socket: WebSocket | undefined;
    let retry: number | undefined;
    let delay = 300;
    let previous: VisitorLiveConnection | null = null;

    function connect() {
      const url = new URL('/api/visitors/live', window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const peer = new WebSocket(url);
      const epoch = Symbol();
      socket = peer;
      peer.onopen = () => { if (active) peer.send(JSON.stringify({ type: 'join', linkId: pinnedLink })); };
      peer.onmessage = event => {
        if (!active || socket !== peer || typeof event.data !== 'string') return;
        let message;
        try { message = JSON.parse(event.data); } catch { peer.close(); return; }
        if (message?.type === 'ended') {
          active = false;
          previous = null;
          readyEpoch.current = undefined;
          setConnection(null);
          ended();
          peer.close();
          return;
        }
        if (!noticeMessage(message) || (message.type !== 'ready' && !previous)) return;
        const scope = message.type === 'ready' ? message.scope : previous?.scope;
        if (!scope) return;
        if (message.type === 'ready') readyEpoch.current = epoch;
        const next = { linkId: pinnedLink, scope, epoch, revision: message.revision, writable: message.writable, participants: message.participants };
        if (!previous || previous.revision !== next.revision || previous.writable !== next.writable) refresh();
        previous = next;
        delay = 300;
        setConnection(next);
      };
      peer.onclose = () => {
        if (!active || socket !== peer) return;
        previous = null;
        readyEpoch.current = undefined;
        setConnection(null);
        refresh();
        retry = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 4000);
      };
    }

    connect();
    return () => {
      active = false;
      readyEpoch.current = undefined;
      window.clearTimeout(retry);
      socket?.close();
    };
  }, [linkId, refresh, ended]);

  return { connection: connection?.linkId === linkId ? connection : null, readyEpoch };
}
