import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const validPort = (value) => Number.isInteger(value) && value >= 1024 && value <= 65535;
const localEndpoint = /^ws:\/\/127\.0\.0\.1:([1-9]\d{3,4})\/[\da-f]{32}$/;
const probeAlias = /^[a-zA-Z\d-]{1,32}$/;
export const maxRemoteBrowserPages = 120;
const maxPagesPerProbe = 24;

export async function loadRemoteProbes(path) {
  let data;
  try { data = JSON.parse(await readFile(path, 'utf8')); } catch {
    throw new Error('Le fichier de sondes doit contenir un JSON lisible.');
  }
  if (!validPort(data?.fixturePort) || !Array.isArray(data.probes) || !data.probes.length || data.probes.length > maxRemoteBrowserPages) {
    throw new Error(`Le fichier de sondes doit définir un port de recette et de 1 à ${maxRemoteBrowserPages} sondes.`);
  }
  const names = new Set();
  const ports = new Set([data.fixturePort]);
  const probes = data.probes.map((entry, index) => {
    const { name, endpoint, pages } = entry ?? {};
    const match = typeof endpoint === 'string' && localEndpoint.exec(endpoint);
    const port = match && Number(match[1]);
    if (typeof name !== 'string' || !probeAlias.test(name) || names.has(name)
      || !validPort(port) || ports.has(port) || !Number.isInteger(pages) || pages < 1 || pages > maxPagesPerProbe) {
      throw new Error(`Sonde ${index + 1} invalide. Vérifiez le nom unique, l’URL WebSocket locale et le nombre de pages.`);
    }
    names.add(name);
    ports.add(port);
    return { name, endpoint, pages };
  });
  if (probes.reduce((total, { pages }) => total + pages, 0) > maxRemoteBrowserPages) {
    throw new Error(`Le fichier de sondes accepte jusqu’à ${maxRemoteBrowserPages} pages Chromium au total.`);
  }
  return { fixturePort: data.fixturePort, probes };
}

export async function loadPhysicalProbeManifest(path, probes) {
  let bytes, manifest;
  try {
    bytes = await readFile(path);
    manifest = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('Le manifeste de placement physique doit contenir un JSON lisible.');
  }
  if (manifest?.version !== 1 || Object.keys(manifest).length !== 2 || !Array.isArray(manifest.placements)) {
    throw new Error('Le manifeste de placement physique doit respecter le format version 1.');
  }

  const remaining = new Set(probes.map(({ name }) => name));
  const hosts = new Set();
  for (const placement of manifest.placements) {
    const { probe, host } = placement ?? {};
    if (typeof host !== 'string' || !probeAlias.test(host) || Object.keys(placement).length !== 2 || !remaining.delete(probe)) {
      throw new Error('Le manifeste doit associer une fois chaque sonde à un alias de poste valide.');
    }
    hosts.add(host.toLowerCase());
  }
  if (remaining.size) throw new Error('Le manifeste doit couvrir toutes les sondes de la recette.');

  return { sha256: createHash('sha256').update(bytes).digest('hex'), declaredHostCount: hosts.size };
}

export const monotonicEpoch = () => performance.timeOrigin + performance.now();

export async function calibrateProbeClock(readProbeClock, now = monotonicEpoch) {
  let best;
  for (let sample = 0; sample < 9; sample++) {
    const before = now();
    const remote = await readProbeClock();
    const after = now();
    if (!Number.isFinite(remote)) throw new Error('Horloge de sonde illisible.');
    const roundTripMs = after - before;
    if (!best || roundTripMs < best.roundTripMs) best = { offsetMs: remote - (before + after) / 2, roundTripMs };
  }
  return best;
}

export function probeClockRun(before, after) {
  const offsetChangeMs = after.offsetMs - before.offsetMs;
  const uncertaintyMs = Math.ceil(Math.max(before.roundTripMs / 2, after.roundTripMs / 2 + Math.abs(offsetChangeMs)) + 1);
  return { before, after, offsetChangeMs, uncertaintyMs };
}

export function chromiumLaunchOptions({ headless = true, chromiumGpu = false } = {}) {
  return chromiumGpu ? { headless, channel: 'chromium', args: ['--enable-gpu'] } : { headless };
}

export function launchProbe({ port = 0, headless = true, chromiumGpu = false } = {}) {
  if (port !== 0 && !validPort(port)) throw new Error('Le port de la sonde doit être compris entre 1024 et 65535.');
  return chromium.launchServer({ host: '127.0.0.1', port, ...chromiumLaunchOptions({ headless, chromiumGpu }) });
}

async function main() {
  const { values } = parseArgs({ options: {
    port: { type: 'string', default: '0' },
    headed: { type: 'boolean', default: false },
    'chromium-gpu': { type: 'boolean', default: false },
    output: { type: 'string', default: '.local/browser-probe.json' },
    help: { type: 'boolean', short: 'h', default: false },
  } });
  if (values.help) {
    console.log('node scripts/browser-probe.mjs [--port N] [--headed] [--chromium-gpu] [--output FICHIER]\n'
      + '--chromium-gpu lance Chromium complet avec --enable-gpu.');
    return;
  }
  const server = await launchProbe({ port: Number(values.port), headless: !values.headed, chromiumGpu: values['chromium-gpu'] });
  const closed = once(server, 'close');
  const stop = () => { void server.close().catch(() => { process.exitCode = 1; }); };
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
  try {
    const endpoint = server.wsEndpoint();
    const path = resolve(values.output);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify({ endpoint }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    console.log(`Sonde Chromium en écoute sur 127.0.0.1:${new URL(endpoint).port}. Adresse de connexion dans ${path}.`);
    await closed;
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM']) process.removeListener(signal, stop);
    await server.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
