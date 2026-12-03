import { WebSocket, WebSocketServer } from 'ws';

const frameOverhead = 14;
const maximumLimit = 2 ** 31 - 1;

function supportedHandshake(request) {
  const headers = request.headersDistinct;
  const key = headers?.['sec-websocket-key'];
  const version = headers?.['sec-websocket-version'];
  return key?.length === 1 && /^[A-Za-z0-9+/]{22}==$/u.test(key[0])
    && version?.length === 1 && version[0] === '13' && headers['sec-websocket-protocol'] === undefined;
}

/** Prepare an inert transport handle. The caller registers that exact handle before calling start.
 * The permit comes from createBoardCallSignal and fence is a synchronous check of its current admission.
 * ready records whether the bridge was established. closed signals that local termination was initiated,
 * without waiting for either peer to finish closing, so the caller can unregister the exact handle.
 */
export function createBoardCallSignalBridge({ timeoutMs = 2_000, maxMessageBytes = 128 * 1024,
  maxPendingMessages = 16, maxPendingBytes = 512 * 1024, maxBufferedBytes = 512 * 1024 } = {}) {
  const limits = [timeoutMs, maxMessageBytes, maxPendingMessages, maxPendingBytes, maxBufferedBytes];
  if (!limits.every(limit => Number.isSafeInteger(limit) && limit > 0 && limit <= maximumLimit)) {
    throw new TypeError('Invalid signal transport limits.');
  }
  const receiverLimits = { maxPayload: maxMessageBytes, maxFragments: 256, maxBufferedChunks: 512 };
  const server = new WebSocketServer({ noServer: true, clientTracking: false, perMessageDeflate: false,
    ...receiverLimits });

  function prepare({ request, socket, head, permit, fence }) {
    const ready = Promise.withResolvers();
    const cancelled = Promise.withResolvers();
    let closed = false;
    let started = false;
    let upstream;
    let downstream;
    let pending = [];
    let pendingBytes = 0;
    const deadline = setTimeout(close, timeoutMs).unref();

    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(deadline);
      pending = [];
      pendingBytes = 0;
      cancelled.resolve(false);
      ready.resolve(false);
      upstream?.terminate();
      if (downstream) downstream.terminate();
      else socket.destroy();
    }

    function eligible() {
      if (closed || socket.destroyed || !socket.readable || !socket.writable) return false;
      try { return fence() === true; } catch { return false; }
    }

    function send(peer, data, binary) {
      if (!eligible() || peer.readyState !== WebSocket.OPEN
        || peer.bufferedAmount + data.byteLength + frameOverhead > maxBufferedBytes) return close();
      try { peer.send(data, { binary }, error => { if (error) close(); }); }
      catch { close(); }
    }

    function receiveUpstream(data, binary) {
      if (!eligible()) return close();
      if (downstream) return send(downstream, data, binary);
      if (pending.length >= maxPendingMessages || pendingBytes + data.byteLength > maxPendingBytes) return close();
      pending.push({ data, binary });
      pendingBytes += data.byteLength;
    }

    async function connect(destination, stillAuthorized) {
      if (!eligible()) return false;
      const opened = Promise.withResolvers();
      // The authorized destination carries the provider ticket. No downstream headers are copied.
      upstream = new WebSocket(destination, { handshakeTimeout: timeoutMs, perMessageDeflate: false,
        ...receiverLimits, followRedirects: false });
      upstream.once('open', () => opened.resolve(true));
      upstream.on('error', close);
      upstream.once('close', close);
      upstream.on('message', receiveUpstream);
      if (!await Promise.race([opened.promise, cancelled.promise])) return false;
      if (await Promise.race([stillAuthorized(), cancelled.promise]) !== true) return false;
      socket.off('data', close);
      // handleUpgrade is synchronous on this dedicated server, with no asynchronous verifier.
      if (!eligible() || upstream.readyState !== WebSocket.OPEN) return false;
      server.handleUpgrade(request, socket, head, peer => {
        downstream = peer;
        peer.on('error', close);
        peer.once('close', close);
        peer.on('message', (data, binary) => send(upstream, data, binary));
        for (const { data, binary } of pending) send(peer, data, binary);
        pending = [];
        pendingBytes = 0;
        clearTimeout(deadline);
        if (!closed) ready.resolve(true);
      });
      return Boolean(downstream && !closed);
    }

    function start() {
      if (started || closed) return ready.promise;
      started = true;
      if (!eligible()) close();
      else void Promise.resolve().then(() => !closed && permit.forward(connect)).then(accepted => {
        if (accepted !== true) close();
      }, close);
      return ready.promise;
    }

    socket.on('error', close);
    socket.once('close', close);
    socket.once('end', close);
    // Consume no application traffic before 101. The HTTP parser has already isolated head.
    socket.once('data', close);
    if (permit?.kind !== 'upgrade' || typeof permit.forward !== 'function' || typeof fence !== 'function'
      || head.byteLength > maxPendingBytes || socket.destroyed || !supportedHandshake(request)) close();
    else socket.resume();
    return { start, ready: ready.promise, close, closed: cancelled.promise.then(() => undefined) };
  }

  return { prepare };
}
