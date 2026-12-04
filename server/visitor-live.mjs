import { WebSocket, WebSocketServer } from 'ws';
import { requireCanonicalOrigin } from './public-ingress.mjs';
import { isContributionVisitorSession, visitorSessionHash } from './visitor-links.mjs';

const linkIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const maximumConnections = 512;
const maximumSessionConnections = 2;
const maximumBufferedBytes = 16 * 1024;
const joinDeadlineMs = 5_000;
const coalesceIntervalMs = 35;
const reviewIntervalMs = 250;
const keepaliveIntervalMs = 20_000;

function reject(socket, status, reason) {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function readJoin(raw, binary) {
  if (binary) return null;
  try {
    const message = JSON.parse(raw.toString());
    if (message?.type === 'join' && Object.keys(message).length === 2
      && typeof message.linkId === 'string' && linkIdPattern.test(message.linkId)) return message.linkId;
  } catch { /* Invalid messages never carry session information back to the client. */ }
  return null;
}

export function createVisitorLive({ origin, allowsHost, limit, readStates }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
  const clients = new Set();
  const connectionCounts = new Map();
  let closed = false;
  let timer;
  let immediate = false;

  function schedule(soon = false, delay = reviewIntervalMs) {
    if (closed || !clients.size || (timer && (!soon || immediate))) return;
    clearTimeout(timer);
    immediate = soon;
    timer = setTimeout(refresh, soon ? coalesceIntervalMs : delay).unref();
  }

  function forget(client) {
    if (!clients.delete(client)) return;
    clearTimeout(client.joinTimer);
    const remaining = connectionCounts.get(client.sessionHash) - 1;
    if (remaining > 0) connectionCounts.set(client.sessionHash, remaining);
    else connectionCounts.delete(client.sessionHash);
    if (client.linkId) schedule(true);
  }

  function send(client, message) {
    const { socket } = client;
    if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > maximumBufferedBytes) {
      socket.terminate();
      forget(client);
      return;
    }
    socket.send(message);
  }

  function end(client) {
    forget(client);
    if (client.socket.readyState !== WebSocket.OPEN) return;
    send(client, '{"type":"ended"}');
    client.socket.close(1008, 'Visitor access ended');
    const deadline = setTimeout(() => client.socket.terminate(), 1_000).unref();
    client.socket.once('close', () => clearTimeout(deadline));
  }

  function refresh() {
    timer = undefined;
    immediate = false;
    const joined = [...clients].filter(client => client.linkId);
    if (!joined.length) return;
    let states;
    try { states = readStates(joined); }
    catch {
      for (const client of joined) end(client);
      return;
    }

    const boards = new Map();
    const admitted = [];
    const time = Date.now();
    let delay = reviewIntervalMs;
    for (const [index, client] of joined.entries()) {
      const state = states[index];
      if (!state || state.expiresAt <= time) {
        end(client);
        continue;
      }
      if (client.socket.readyState !== WebSocket.OPEN || time - client.lastPong >= 2 * keepaliveIntervalMs) {
        client.socket.terminate();
        forget(client);
        continue;
      }
      if (time - client.lastPing >= keepaliveIntervalMs) {
        client.lastPing = time;
        client.socket.ping();
      }
      let sessions = boards.get(state.boardId);
      if (!sessions) boards.set(state.boardId, sessions = new Set());
      sessions.add(client.sessionHash);
      admitted.push({ client, state });
      delay = Math.min(delay, state.expiresAt - time);
    }
    for (const { client, state } of admitted) {
      const { revision, writable, scope } = state;
      const participants = boards.get(state.boardId).size;
      const next = JSON.stringify({ revision, writable, participants });
      if (client.lastState === next) continue;
      const type = client.lastState === undefined ? 'ready' : 'board-changed';
      client.lastState = next;
      send(client, JSON.stringify({ type, revision, writable, participants, ...(type === 'ready' && { scope }) }));
    }
    if (admitted.length) schedule(false, Math.max(1, delay));
  }

  return {
    upgrade(request, socket, head, url) {
      socket.on('error', () => socket.destroy());
      if (closed || request.method !== 'GET' || url.search) return reject(socket, 404, 'Not Found');
      try {
        requireCanonicalOrigin(request, origin);
        if (!allowsHost(request)) return reject(socket, 403, 'Forbidden');
        limit(request);
      } catch (error) {
        return error.status === 429 ? reject(socket, 429, 'Too Many Requests') : reject(socket, 403, 'Forbidden');
      }
      const sessionHash = visitorSessionHash(request);
      if (!isContributionVisitorSession(sessionHash)) return reject(socket, 401, 'Unauthorized');
      if (wss.clients.size >= maximumConnections || (connectionCounts.get(sessionHash) ?? 0) >= maximumSessionConnections) {
        return reject(socket, 429, 'Too Many Requests');
      }
      const [admission] = readStates([{ sessionHash, linkId: null }]);
      if (!admission || admission.expiresAt <= Date.now()) return reject(socket, 401, 'Unauthorized');
      wss.handleUpgrade(request, socket, head, websocket => {
        const time = Date.now();
        const client = { sessionHash, socket: websocket, lastPing: time, lastPong: time };
        clients.add(client);
        connectionCounts.set(sessionHash, (connectionCounts.get(sessionHash) ?? 0) + 1);
        client.joinTimer = setTimeout(() => end(client), joinDeadlineMs).unref();
        websocket.once('close', () => forget(client));
        websocket.on('error', () => { websocket.terminate(); forget(client); });
        websocket.on('pong', () => { client.lastPong = Date.now(); });
        websocket.on('message', (raw, binary) => {
          if (!clients.has(client)) return;
          if (client.linkId) return end(client);
          const linkId = readJoin(raw, binary);
          if (!linkId) return end(client);
          clearTimeout(client.joinTimer);
          client.linkId = linkId;
          schedule(true);
        });
      });
    },
    invalidate() { schedule(true); },
    close() {
      closed = true;
      clearTimeout(timer);
      for (const client of clients) forget(client);
      for (const socket of wss.clients) socket.terminate();
      wss.close();
    },
  };
}
