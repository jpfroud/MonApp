import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { lstatSync } from 'node:fs';
import { connect, createServer, isIP } from 'node:net';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openDatabase } from './database.mjs';

const handoverVersion = 2;
const validId = id => typeof id === 'string' && /^[a-f0-9]{20}$/.test(id);
const validProof = (expected, supplied) => expected === null ? supplied === null
  : typeof supplied === 'string' && /^[a-f0-9]{64}$/u.test(supplied)
    && timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(supplied, 'hex'));
const send = (socket, message) => socket.write(JSON.stringify(message) + '\n');
const refused = () => new Error('Rolling handover refused');

// The preface exists exclusively on the private Unix socket, never on a public port.
function receive(socket, maximum = 512) {
  return new Promise((resolve, reject) => {
    let count = 0;
    const chunks = [];
    function cleanup() {
      socket.pause();
      socket.off('data', read);
      socket.off('close', fail);
      socket.off('end', fail);
    }
    function fail() { cleanup(); reject(refused()); }
    function read(chunk) {
      const end = chunk.indexOf(10);
      const part = end < 0 ? chunk : chunk.subarray(0, end);
      count += part.length;
      if (count > maximum) return fail();
      chunks.push(part);
      if (end < 0) return;
      cleanup();
      if (end + 1 < chunk.length) socket.unshift(chunk.subarray(end + 1));
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
      catch { reject(refused()); }
    }
    if (socket.destroyed || socket.readableEnded) return fail();
    socket.on('data', read).once('close', fail).once('end', fail).resume();
  });
}

function guard(socket) {
  socket.on('error', () => socket.destroy());
  socket.setTimeout(18000, () => socket.destroy());
  return socket;
}

// Keep the admission record separate from the business schema. Only the current
// owner can grant a successor. Concurrent candidates cannot both win the CAS.
export async function startRolling(app, { dbPath, host, port }) {
  const { server } = app;
  if (!/^[a-f0-9]{64}$/u.test(app.handoverProfile ?? '')) throw refused();
  const root = join(dirname(resolve(dbPath)), '.' + basename(dbPath) + '.rolling');
  const info = lstatSync(root);
  if (process.platform !== 'linux' || !info.isDirectory() || (info.mode & 0o077) || info.uid !== process.getuid()) throw refused();
  const id = randomBytes(10).toString('hex');
  function address(name) {
    if (!validId(name)) throw refused();
    const path = join(root, name + '.sock');
    if (Buffer.byteLength(path) >= 104) throw refused();
    return path;
  }
  const registry = openDatabase(join(root, 'owner.sqlite'));
  registry.exec('PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS slot (k INTEGER PRIMARY KEY CHECK(k=1), owner TEXT NOT NULL)');
  const owner = () => registry.prepare('SELECT owner FROM slot WHERE k=1').get()?.owner;
  const replace = (old, next) => registry.prepare('UPDATE slot SET owner=? WHERE k=1 AND owner=?').run(next, old).changes === 1;
  let mode = 'waiting';
  let successor;
  let transferring;
  const waiting = new Set();
  const relays = new Set();
  const controls = new Set();
  // Preserve Node's HTTP parser, including upgrade handling and the original IP.
  const listeners = server.listeners('connection');
  if (listeners.length !== 1) throw refused();
  const [http] = listeners;
  server.off('connection', http);
  function dispatch(socket) {
    if (socket.destroyed) return;
    if (mode === 'waiting') {
      if (waiting.size >= 1024) return socket.destroy();
      socket.once('error', () => socket.destroy());
      socket.pause();
      waiting.add(socket);
      socket.once('close', () => waiting.delete(socket));
      return;
    }
    if (mode === 'active') {
      http.call(server, socket);
      socket.resume();
      return;
    }
    if (mode !== 'relay') return socket.destroy();
    let peer;
    try {
      const current = owner();
      if (!current || current === id) return socket.destroy();
      peer = connect(address(current));
    } catch { return socket.destroy(); }
    relays.add(socket);
    socket.on('error', () => peer.destroy());
    peer.on('error', () => socket.destroy());
    socket.once('close', () => { relays.delete(socket); peer.destroy(); });
    peer.once('close', () => socket.destroy());
    send(peer, { forward: socket.remoteAddress });
    peer.pipe(socket).pipe(peer);
  }
  server.on('connection', dispatch);
  function release(next) {
    mode = next;
    for (const socket of waiting) dispatch(socket);
    waiting.clear();
  }

  async function give(socket, target) {
    let packet;
    try {
      await app.part();
      mode = 'waiting';
      await app.drain();
      if (socket.destroyed) throw refused();
      packet = app.exportPending();
      send(socket, { packet });
      const reply = await receive(socket);
      if (reply.accept !== target || !replace(id, target)) throw refused();
      successor = target;
      release('relay');
      socket.end('{"active":true}\n');
    } catch {
      socket.destroy();
      if (!successor) {
        if (packet) app.importPending(packet);
        app.resume();
        release('active');
      }
    }
  }

  async function incoming(socket) {
    const message = await receive(socket);
    if (message.forward && isIP(message.forward)) {
      controls.delete(socket);
      socket.setTimeout(0);
      Object.defineProperty(socket, 'remoteAddress', { value: message.forward });
      return dispatch(socket);
    }
    if (mode !== 'active' || message.version !== handoverVersion || message.profile !== app.handoverProfile
      || !validId(message.take) || message.take === id || transferring
      || !validProof(app.handoverProof(id, message.take), message.proof)) throw refused();
    transferring = give(socket, message.take);
    try { await transferring; } finally { transferring = undefined; }
  }
  const channel = createServer(socket => {
    controls.add(socket);
    socket.once('close', () => controls.delete(socket));
    void incoming(guard(socket)).catch(() => socket.destroy());
  });
  async function take(previous) {
    const peer = guard(connect(address(previous)));
    try {
      try { await once(peer, 'connect'); }
      catch (error) {
        if (['ECONNREFUSED', 'ENOENT'].includes(error.code) && replace(previous, id)) return;
        throw refused();
      }
      send(peer, { version: handoverVersion, profile: app.handoverProfile, take: id,
        proof: app.handoverProof(previous, id) });
      const { packet } = await receive(peer, 4 * 1024 * 1024 + 512);
      app.importPending(packet);
      if (!app.ready()) throw refused();
      send(peer, { accept: id });
      try { await receive(peer); } catch { /* The admission record settles a lost final response. */ }
      if (owner() !== id) throw refused();
    } finally { peer.destroy(); }
  }
  function dispose() {
    release('closed');
    for (const socket of controls) socket.destroy();
    channel.close();
    registry.prepare('DELETE FROM slot WHERE k=1 AND owner=?').run(id);
    registry.close();
  }
  try {
    channel.listen(address(id));
    await once(channel, 'listening');
    server.listen(port, host);
    await once(server, 'listening');
    if (!app.ready()) throw refused();
    registry.prepare('INSERT OR IGNORE INTO slot(k,owner) VALUES(1,?)').run(id);
    const previous = owner();
    if (previous !== id) await take(previous);
    app.resume();
    release('active');
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    async stop() {
      if (transferring) await transferring;
      try {
        if (mode === 'active') {
          mode = 'stopping';
          await app.drain();
        } else if (mode === 'relay') {
          // Give routers a chance to remove the terminating endpoint before refusing new connections.
          await delay(5000);
        }
      } finally {
        dispose();
        // Let requests already on the former router complete before retiring it.
        if (relays.size) setTimeout(() => { for (const client of relays) client.destroy(); }, 12000).unref();
      }
    },
  };
}
