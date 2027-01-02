import { useEffect, useRef, useState } from 'react';
import { dropLive } from './live-drop';
import type { VisitorPresenceMessage } from './visitor/presence-messages';
import { withReadNames } from './visitor/visitor-names.ts';
import { projectionToken, visitorProjectionDelta, type VisitorProjectionDelta } from './visitor-projection';
import { watchSilence } from './live-silence';
import { retryWait } from './retry-wait';

/** Rend de quoi cesser d’écouter. L’état de la séance déjà reçu est redonné aussitôt. */
export type ObserveVisitorRoom = (listener: (message: VisitorPresenceMessage) => void) => () => void;

/** Présence sur la même liaison que le tableau, si le serveur la propose. */
export interface VisitorPresenceChannel {
  send(message: object): void;
  /** Vrai tant que des envois précédents attendent. */
  busy(): boolean;
}

export interface VisitorLiveConnection {
  linkId: string;
  scope: string;
  epoch: symbol;
  revision: number;
  writable: boolean;
  participants: number;
  observe: ObserveVisitorRoom;
  presence?: VisitorPresenceChannel;
  /** Lien en lecture : de quoi voir et suivre les animateurs, sans rien montrer de soi. */
  animators?: VisitorPresenceChannel;
}

interface VisitorLiveNotice {
  type: 'ready' | 'board-changed';
  scope?: string;
  revision: number;
  writable: boolean;
  participants: number;
  projection?: number;
  projectionChannel?: string;
  presence?: number;
  animators?: number;
}

export interface VisitorProjectionRead { channel: string; scope: string; epoch: symbol }
export interface VisitorCommentAnchor { objectId: string; createdRevision: number }
export type VisitorCommentNotice = 'ready' | 'changed' | 'unavailable';
type VisitorCommentObserver = (notice: VisitorCommentNotice) => void;
export type WatchVisitorComments = (epoch: symbol, anchor: VisitorCommentAnchor, observe: VisitorCommentObserver) => (() => void) | undefined;

interface VisitorLiveReads {
  begin(full: boolean): VisitorProjectionRead | undefined;
  current(): VisitorProjectionRead | undefined;
  installed(read: VisitorProjectionRead, basis: unknown, revision: number): void;
  shouldPoll(): boolean;
  expect(revision: number): void;
}

const catchupMs = 8000;
const presenceTypes = new Set<unknown>(['visitor-self', 'visitor-typing', 'visitor-typing-end', 'visitor-typing-rule', 'visitor-typing-batch', 'visitor-motions', 'visitor-people', 'visitor-cursors', 'visitor-cursor-paths', 'visitor-followers', 'visitor-follow-view', 'visitor-follow-ended',
  'visitor-follow-hold', 'visitor-focus-request', 'visitor-timer', 'visitor-voting', 'visitor-presentation', 'visitor-reactions', 'visitor-reaction-policy', 'visitor-laser', 'visitor-laser-clear'] satisfies VisitorPresenceMessage['type'][]);

function noticeMessage(input: unknown): input is VisitorLiveNotice {
  if (!input || typeof input !== 'object') return false;
  const { type, scope, revision, writable, participants } = input as Partial<VisitorLiveNotice>;
  return (type === 'ready' || type === 'board-changed') && (type !== 'ready' || typeof scope === 'string' && scope.length > 0)
    && Number.isSafeInteger(revision) && typeof writable === 'boolean' && Number.isSafeInteger(participants);
}

export function useVisitorLive(linkId: string | undefined, refresh: (full?: boolean) => number, ended: () => void,
  applyProjection: (delta: VisitorProjectionDelta, connection: VisitorLiveConnection) => boolean) {
  const [connection, setConnection] = useState<VisitorLiveConnection | null>(null);
  const readyEpoch = useRef<symbol | undefined>(undefined);
  const reads = useRef<VisitorLiveReads | null>(null);
  const watchComments = useRef<WatchVisitorComments | null>(null);

  useEffect(() => {
    if (!linkId) return;
    const pinnedLink = linkId;
    let active = true;
    let socket: WebSocket | undefined;
    let retry: number | undefined;
    let delay = 300;
    let refused = false;
    let previous: VisitorLiveConnection | null = null;
    let stopWatchdog: (() => void) | undefined;

    function connect() {
      retry = undefined;
      const url = new URL('/api/visitors/live', window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      // Un navigateur garde une visite par lien : le serveur choisit celle-ci. Un serveur antérieur n’en tient pas compte.
      const peer = new WebSocket(url, `canevif-visit.${pinnedLink}`);
      watchSilence(peer, () => false); // L’ouverture seule : une visite relit ce qui lui manque par ses propres demandes.
      const epoch = Symbol();
      socket = peer;
      let channel: string | undefined;
      let pending: VisitorProjectionRead | undefined;
      let projected = false;
      let appliedRevision = -1;
      let expectedRevision = -1;
      let watchdog: number | undefined;
      let commentWatch: { id: string; observe: VisitorCommentObserver } | undefined;
      const listeners = new Set<(message: VisitorPresenceMessage) => void>();
      /** Le dernier état de la séance : il peut arriver avant que la page n’écoute. */
      const stage = new Map<string, VisitorPresenceMessage>();
      const observe: ObserveVisitorRoom = listener => {
        listeners.add(listener);
        for (const message of stage.values()) listener(message);
        return () => { listeners.delete(listener); };
      };
      const current = () => active && socket === peer;
      function stopTimer() {
        window.clearTimeout(watchdog);
        watchdog = undefined;
      }
      stopWatchdog = stopTimer;
      function send(message: object) {
        if (current() && peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify(message));
      }
      const presence: VisitorPresenceChannel = {
        send,
        busy: () => peer.bufferedAmount > 8192,
      };
      function renewBasis(notify = false) {
        projected = false;
        stopTimer();
        pending = channel && previous ? { channel, scope: previous.scope, epoch } : undefined;
        if (notify) send({ type: 'projection-refresh' });
      }
      function expectRevision(revision: number) {
        expectedRevision = Math.max(expectedRevision, revision);
        if (appliedRevision >= expectedRevision) { stopTimer(); return; }
        if (!projected || watchdog !== undefined) return;
        watchdog = window.setTimeout(() => {
          if (!current()) return;
          renewBasis(true);
          refresh(true);
        }, catchupMs);
      }
      const controls: VisitorLiveReads = {
        begin(full) {
          if (!full) return undefined;
          if (projected) renewBasis(true);
          return pending;
        },
        current: () => pending,
        installed(read, basis, revision) {
          if (!current() || pending !== read) return;
          pending = undefined;
          if (!projectionToken(basis)) {
            channel = undefined;
            if ((previous?.revision ?? -1) > revision) refresh();
            return;
          }
          appliedRevision = revision;
          projected = true;
          send({ type: 'projection-base', basis });
          expectRevision(previous?.revision ?? revision);
        },
        shouldPoll: () => !projected,
        expect(revision) {
          if (channel) expectRevision(revision);
          else refresh();
        },
      };
      reads.current = controls;
      watchComments.current = (expectedEpoch, anchor, observe) => {
        if (epoch !== expectedEpoch || !current() || !previous?.writable || peer.readyState !== WebSocket.OPEN) return;
        if (commentWatch) send({ type: 'visitor-comments-unwatch', watchId: commentWatch.id });
        const id = crypto.randomUUID();
        commentWatch = { id, observe };
        send({ type: 'visitor-comments-watch', watchId: id, ...anchor });
        return () => {
          if (commentWatch?.id !== id) return;
          commentWatch = undefined;
          send({ type: 'visitor-comments-unwatch', watchId: id });
        };
      };
      peer.onopen = () => { if (active) peer.send(JSON.stringify({ type: 'join', linkId: pinnedLink })); };
      peer.onmessage = event => {
        if (!current() || typeof event.data !== 'string') return;
        let message;
        try { message = JSON.parse(event.data); } catch { peer.close(); return; }
        if (message?.type === 'ended') {
          active = false;
          previous = null;
          reads.current = null;
          watchComments.current = null;
          stopTimer();
          readyEpoch.current = undefined;
          setConnection(null);
          ended();
          peer.close();
          return;
        }
        if (presenceTypes.has(message?.type)) {
          message = withReadNames(message);
          if (message.type === 'visitor-timer' || message.type === 'visitor-presentation') stage.set(message.type, message);
          for (const listener of listeners) listener(message);
          return;
        }
        if (commentWatch && message?.watchId === commentWatch.id) {
          if (message.type === 'visitor-comments-ready') commentWatch.observe('ready');
          if (message.type === 'visitor-comments-changed') commentWatch.observe('changed');
          if (message.type === 'visitor-comments-unavailable') commentWatch.observe('unavailable');
          return;
        }
        if (message?.type === 'projection-refresh' && channel) {
          renewBasis();
          refresh(true);
          return;
        }
        if (message?.type === 'projection-delta') {
          if (!projected || !previous) return;
          if (!visitorProjectionDelta(message) || message.fromRevision !== appliedRevision || !applyProjection(message, previous)) {
            renewBasis(true);
            refresh(true);
            return;
          }
          appliedRevision = message.revision;
          send({ type: 'projection-applied', ack: message.ack });
          expectRevision(appliedRevision);
          return;
        }
        if (!noticeMessage(message) || (message.type !== 'ready' && !previous)) return;
        const scope = message.type === 'ready' ? message.scope : previous?.scope;
        if (!scope) return;
        const first = !previous;
        if (message.type === 'ready') {
          if (!first) { peer.close(); return; }
          readyEpoch.current = epoch;
          if (message.projection === 1 && projectionToken(message.projectionChannel)) channel = message.projectionChannel;
        }
        const next = { linkId: pinnedLink, scope, epoch, revision: message.revision, writable: message.writable, participants: message.participants, observe,
          presence: message.type === 'ready' ? message.presence === 1 ? presence : undefined : previous?.presence,
          animators: message.type === 'ready' ? message.animators === 1 ? presence : undefined : previous?.animators };
        const changed = first || previous?.revision !== next.revision || previous?.writable !== next.writable;
        previous = next;
        delay = 300;
        refused = false;
        setConnection(next);
        if (channel && first) {
          renewBasis();
          refresh(true);
        } else if (channel) expectRevision(next.revision);
        else if (changed) refresh();
      };
      peer.onclose = () => {
        if (!current() || retry !== undefined) return;
        const interrupted = previous !== null;
        stopTimer();
        previous = null;
        reads.current = null;
        watchComments.current = null;
        readyEpoch.current = undefined;
        setConnection(null);
        // Le premier refus relit le tableau : le lien a pu être retiré pendant l’ouverture. Les suivants laissent faire la lecture périodique.
        if (interrupted || !refused) refresh();
        refused = !interrupted;
        retry = window.setTimeout(connect, retryWait(delay));
        delay = Math.min(delay * 2, 10_000);
      };
    }

    const networkLost = () => { if (socket) dropLive(socket); };
    /** Le réseau revient : ne pas attendre la fin du délai entre deux essais. */
    const networkBack = () => {
      if (retry === undefined) return;
      window.clearTimeout(retry);
      delay = 300;
      connect();
    };
    window.addEventListener('offline', networkLost);
    window.addEventListener('online', networkBack);
    connect();
    return () => {
      window.removeEventListener('offline', networkLost);
      window.removeEventListener('online', networkBack);
      active = false;
      readyEpoch.current = undefined;
      reads.current = null;
      watchComments.current = null;
      stopWatchdog?.();
      window.clearTimeout(retry);
      socket?.close();
    };
  }, [linkId, refresh, ended, applyProjection]);

  return { connection: connection?.linkId === linkId ? connection : null, readyEpoch, reads, watchComments };
}
