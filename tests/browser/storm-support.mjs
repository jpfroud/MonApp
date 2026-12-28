/**
 * Banc malmené : plusieurs pods réels sur une base jetable, et des pages réelles dont chacune a son propre réseau.
 * Chaque page passe par son relais (`network`) : octets retardés dans chaque sens, connexions indépendantes, donc réponses HTTP et direct réordonnés
 * entre eux, coupures, pod de destination changé. Le tirage au sort est rejouable (`dice`) ; l’heure exacte des réponses ne l’est pas.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { keyFolder } from '../postgres/service/pod-servers.mjs';
import { query, root, serviceBase, until } from '../postgres/service/support.mjs';

export { pause, query };
export const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;

/** Tirage rejouable (mulberry32). */
export function dice(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = state + 0x6D2B79F5 | 0;
    let mixed = Math.imul(state ^ state >>> 15, 1 | state);
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed;
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
  };
  const between = (low, high) => Math.floor(low + next() * (high - low + 1));
  return { next, between, pick: list => list[between(0, list.length - 1)],
    /** `{ nom: poids }` */
    weigh(weights) {
      let left = next() * Object.values(weights).reduce((sum, weight) => sum + weight, 0);
      return Object.keys(weights).find(name => (left -= weights[name]) < 0) ?? Object.keys(weights)[0];
    } };
}

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

/** `codes` : le dossier du Canevif de chaque pod, pour en mêler deux versions ; sans lui, celui-ci partout. */
export async function cluster(t, count, env = {}, codes = [root]) {
  const base = await serviceBase(t);
  // Personne n’écoute à cette adresse : seuls les relais y mènent, chacun au pod de son choix.
  const origin = `https://localhost:${await freePort()}`;
  const keys = keyFolder(randomBytes(32).toString('hex'));
  const pods = [];
  let names = 0;
  async function start(index, code = codes[index % codes.length]) {
    const [port, door] = [await freePort(), await freePort()];
    const { NODE_OPTIONS: _, ...inherited } = process.env;
    const child = spawn(process.execPath, ['server/index.mjs'], { cwd: code, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...inherited, NODE_NO_WARNINGS: '1', NODE_ENV: 'test', CANEVIF_DB: base.address(), PORT: String(port), CANEVIF_BOARD_DESKS: '2',
        CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_SECURE_COOKIES: '1', CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1',
        CANEVIF_HTTPS: '1', CANEVIF_HTTPS_CERT_FILE: join(certificates, 'server.pem'), CANEVIF_HTTPS_KEY_FILE: join(certificates, 'server.key'),
        ...count > 1 && { CANEVIF_POD_PORT: String(door), CANEVIF_KEYS: keys, CANEVIF_POD_NAME: `pod-${index}-${++names}`, CANEVIF_POD_IP: '127.0.0.1' }, ...env } });
    const pod = { index, port, child, said: '', frozen: false, up: false };
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { pod.said += text; });
    pods[index] = pod;
    await until(() => { if (child.exitCode !== null) throw new Error(pod.said); return pod.said.includes('Canevif · https'); }, 40_000);
    pod.up = true;
    return pod;
  }
  t.after(async () => { for (const { child } of pods) { child.kill('SIGCONT'); child.kill('SIGKILL'); if (child.exitCode === null && child.signalCode === null) await once(child, 'exit'); } });
  for (let index = 0; index < count; index++) await start(index);
  return { base, origin, pods, start,
    async stop(index, signal) {
      const { child } = pods[index];
      pods[index].up = false;
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGCONT');
      child.kill(signal);
      await once(child, 'exit');
    },
    freeze(index) { pods[index].frozen = true; pods[index].child.kill('SIGSTOP'); },
    thaw(index) { pods[index].frozen = false; pods[index].child.kill('SIGCONT'); },
  };
}

/** Le réseau d’une page. `delay()` donne le retard, en millisecondes, du prochain paquet d’une connexion dans un sens. */
export async function network(t, pods, home) {
  const tunnels = new Set();
  const state = { home, delay: () => 0, down: false };
  function lane(from, to) {
    let last = 0;
    const waiting = [];
    from.on('data', chunk => {
      last = Math.max(last, performance.now() + state.delay());
      waiting.push(chunk);
      // Deux minuteries de même échéance peuvent se croiser : chacune livre le plus ancien paquet, pas le sien.
      setTimeout(() => { const next = waiting.shift(); if (!to.destroyed) to.write(next); }, Math.max(0, last - performance.now()));
    });
    from.on('error', () => {});
    from.on('close', function close() { if (waiting.length) setTimeout(close, 1 + Math.max(0, last - performance.now())); else to.destroy(); });
  }
  const server = createServer(client => {
    client.on('error', () => {});
    client.once('data', head => {
      if (state.down || !/^CONNECT /u.test(String(head))) return client.destroy();
      const live = pods.filter(({ up }) => up);
      const pod = live.find(({ index }) => index === state.home) ?? live[0];
      if (!pod) return client.destroy();
      const target = connect(pod.port, '127.0.0.1');
      const tunnel = { client, target };
      tunnels.add(tunnel);
      client.once('close', () => tunnels.delete(tunnel));
      target.once('error', () => client.destroy());
      target.once('connect', () => { client.write('HTTP/1.1 200 OK\r\n\r\n'); lane(client, target); lane(target, client); });
    });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const cut = () => { for (const { client, target } of tunnels) { client.destroy(); target.destroy(); } };
  t.after(() => { cut(); server.close(); });
  return Object.assign(state, { proxy: { server: `http://127.0.0.1:${server.address().port}` }, cut });
}

/** Relevé posé dans chaque page avant son premier script : ce que React donne au tableau, ce que le tableau peint, ce que la page annonce. */
export function pageProbe() {
  const current = fiber => {
    if (!fiber.return) return fiber.stateNode.current;
    const parent = current(fiber.return);
    for (let child = parent?.child; child; child = child.sibling) if (child === fiber || child === fiber.alternate) return child;
    return fiber;
  };
  const props = () => {
    const canvas = document.querySelector('[data-testid="board-canvas"]');
    const key = canvas && Object.keys(canvas).find(name => name.startsWith('__reactFiber$'));
    for (let fiber = canvas?.[key]; fiber; fiber = fiber.return) {
      if (Array.isArray(fiber.memoizedProps?.objects) && 'canEdit' in fiber.memoizedProps) return current(fiber).memoizedProps;
    }
    return undefined;
  };
  const said = [];
  const storm = window.storm = { said, painted: new Map(), log: [], watching: false,
    privately: () => Boolean(props()?.placePrivateNote),
    objects: () => props()?.objects, canEdit: () => props()?.canEdit, status: () => document.querySelector('#connection-status')?.textContent };
  // Les notes d’essai ont chacune un repère « §nom » : là où il est peint, là est l’objet pour la personne.
  let frame = new Map(), before = new Map();
  const write = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
    const mark = storm.watching && this.canvas.isConnected && /§\w+/u.exec(text)?.[0];
    if (mark) { const at = this.getTransform().transformPoint({ x, y }); frame.set(mark, [Math.round(at.x), Math.round(at.y)]); }
    return write.call(this, text, x, y, ...rest);
  };
  storm.watch = () => {
    storm.watching = true;
    const tick = () => {
      if (frame.size) {
        for (const [mark, at] of frame) {
          const old = before.get(mark);
          if (!old || Math.abs(old[0] - at[0]) + Math.abs(old[1] - at[1]) > 2) storm.log.push([Math.round(performance.now()), mark, ...at]);
        }
        for (const mark of before.keys()) if (!frame.has(mark)) storm.log.push([Math.round(performance.now()), mark]);
        [before, frame] = [frame, new Map()];
      }
      if (storm.watching) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  // Où est allée chaque touche : un champ, un champ en lecture seule, ou le tableau.
  storm.keys = [];
  addEventListener('keydown', event => {
    const { target } = event;
    storm.keys.push([Date.now(), event.key, target.dataset?.testid ?? target.tagName, target.readOnly === true, target.value?.slice(-12)]);
    if (storm.keys.length > 4000) storm.keys.splice(0, 2000);
  }, true);
  const seen = new Map();
  const listen = () => {
    for (const node of document.querySelectorAll('[role="status"], [role="alert"], [role="alertdialog"], .toast, textarea:not([data-testid^="canvas-"])')) {
      if (node.id === 'connection-status') continue;
      const text = (node.value ?? node.textContent).trim();
      if (text && seen.get(node) !== text) said.push([Date.now(), `${node.tagName === 'TEXTAREA' ? 'RENDU : ' : ''}${text}`.slice(0, 600)]);
      seen.set(node, text);
    }
  };
  addEventListener('DOMContentLoaded', () => { new MutationObserver(listen).observe(document.body, { childList: true, subtree: true, characterData: true }); });
}
