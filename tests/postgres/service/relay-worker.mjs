/** Fil du relais (support.mjs) : à part, car le fil qui appelle la base dort pendant l’échange. */
import { connect, createServer } from 'node:net';
import { parentPort, workerData } from 'node:worker_threads';

const { from, to, delay = 0 } = workerData;
const pairs = new Set();
const held = new Set(); // Côté base d’une liaison dont seul le client est parti : PostgreSQL ne l’apprend pas.
const state = { open: true, mute: false, marker: undefined, deliver: true, cuts: 0 };
const server = createServer(client => {
  if (!state.open) return client.destroy();
  // Une base muette : la liaison s’ouvre ou reste ouverte, et plus rien ne répond.
  const base = connect(to);
  const pair = [client, base];
  pairs.add(pair);
  let silent = false;
  client.on('data', chunk => {
    if (state.marker && chunk.includes(state.marker)) {
      state.marker = undefined;
      state.cuts++;
      silent = true;
      if (!state.deliver) { client.destroy(); base.destroy(); return; }
      // La base répond : sa transaction est finie, mais personne ne le saura.
      base.once('data', () => setTimeout(() => { client.destroy(); base.destroy(); }, 200));
    }
    base.write(chunk);
  });
  // Une seule file par prise : deux morceaux d’une même réponse ne se doublent jamais.
  const late = [];
  const flush = () => {
    while (late.length && performance.now() >= late[0].until) client.write(late.shift().chunk);
    if (late.length) setImmediate(flush);
  };
  base.on('data', chunk => {
    if (silent || state.mute) return;
    if (!delay) return client.write(chunk);
    // setTimeout arrondit à la milliseconde supérieure : l’attente active garde le délai demandé, sur un cœur à part.
    late.push({ chunk, until: performance.now() + delay });
    if (late.length === 1) flush();
  });
  for (const [one, other] of [pair, pair.toReversed()]) one.on('error', () => {}).on('close', () => { other.destroy(); pairs.delete(pair); });
});
const cut = () => { for (const pair of pairs) for (const socket of pair) socket.destroy(); };
parentPort.on('message', ({ rank, set, cut: now }) => {
  Object.assign(state, set);
  if (now === 'client') for (const pair of pairs) { pair[1].removeAllListeners('close'); pair[0].removeAllListeners('close').destroy(); pairs.delete(pair); held.add(pair[1]); }
  else if (now) cut();
  parentPort.postMessage({ rank, cuts: state.cuts });
});
server.listen(from, () => parentPort.postMessage({ rank: 0 }));
