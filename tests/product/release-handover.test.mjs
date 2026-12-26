/**
 * Mise à jour roulante, sans cluster : deux processus, l’ancienne version puis la nouvelle, derrière un répartiteur qui fait ce que font le Service
 * et la Route. Il n’envoie qu’aux pods prêts, cesse avec un peu de retard d’envoyer à un pod qui s’en va, et garde une personne sur son pod par un cookie.
 * Chaque processus a sa base : ce qui se partage entre pods relève des étapes D1 à D6.
 */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { Agent, createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { previousAsset, previousStaticRoot } from '../../server/previous-assets.mjs';
import { createReleaseWatch, otherRelease, releaseAssets } from '../../src/new-release.ts';

const names = { avant: 'index-AvantAA1.js', apres: 'index-ApresBB2.js' };
const page = name => `<!doctype html><script type="module" src="/assets/${name}"></script>`;

async function releases(t) {
  const folder = await mkdtemp(join(tmpdir(), 'canevif-versions-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const [release, name] of Object.entries(names)) {
    await mkdir(join(folder, release, 'assets'), { recursive: true });
    await writeFile(join(folder, release, 'index.html'), page(name));
    await writeFile(join(folder, release, 'sw.js'), `// ${release}`);
    await writeFile(join(folder, release, `seul-${release}.txt`), release);
    await writeFile(join(folder, release, 'assets', name), `// ${release}`);
  }
  return folder;
}
async function start(t, ...folders) {
  const child = fork(fileURLToPath(new URL('../support/release-worker.mjs', import.meta.url)), folders, { stdio: 'ignore' });
  t.after(() => child.kill('SIGKILL'));
  const [{ port }] = await once(child, 'message');
  return { child, port, listed: false };
}
const ask = (port, path, { headers = {}, method, agent = false } = {}) => new Promise(resolve => {
  const sent = request({ host: '127.0.0.1', port, path, headers, method, agent }, response => {
    let body = '';
    response.setEncoding('utf8').on('data', chunk => { body += chunk; }).on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
  });
  sent.on('error', error => resolve({ status: error.code })).end();
});
async function balancer(t, pods) {
  let turn = 0;
  const server = createServer(async (incoming, outgoing) => {
    const listed = pods.filter(pod => pod.listed);
    const kept = listed.find(pod => incoming.headers.cookie === `pod=${pod.port}`);
    const pod = kept ?? listed[turn++ % listed.length];
    const { status, headers, body } = await ask(pod.port, incoming.url);
    outgoing.writeHead(typeof status === 'number' ? status : 502, { ...(headers?.['content-type'] && { 'Content-Type': headers['content-type'] }), ...(!kept && { 'Set-Cookie': `pod=${pod.port}` }) });
    outgoing.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return server.address().port;
}

test('une mise à jour roulante ne refuse aucune demande, ni aux pages déjà ouvertes, ni aux nouvelles', { timeout: 60_000 }, async t => {
  const folder = await releases(t);
  const old = await start(t, join(folder, 'avant'));
  const pods = [old];
  old.listed = true;
  const port = await balancer(t, pods);
  const refused = [];
  const served = { avant: 0, apres: 0, mixed: 0 };
  let running = true;
  const expect = (what, { status }) => { if (status !== 200) refused.push(`${what} ${status}`); };
  /** Une page ouverte avant la mise à jour : elle garde son cookie et redemande ses propres fichiers. */
  async function opened() {
    let cookie = `pod=${old.port}`;
    while (running) {
      const answer = await ask(port, `/assets/${names.avant}`, { headers: { Cookie: cookie } });
      expect('ancien fichier', answer);
      cookie = answer.headers?.['set-cookie']?.[0] ?? cookie;
      expect('service', await ask(port, '/api/auth/me', { headers: { Cookie: cookie } }));
      await wait(2);
    }
  }
  /** Une personne qui arrive : l’accueil, puis les fichiers qu’il nomme, sur le même pod. */
  async function arriving() {
    while (running) {
      const home = await ask(port, '/');
      expect('accueil', home);
      const cookie = home.headers?.['set-cookie']?.[0];
      for (const path of releaseAssets(home.body ?? '')) {
        const answer = await ask(port, path, { headers: { Cookie: cookie } });
        expect(`fichier de l’accueil ${path}`, answer);
        if (answer.headers?.['set-cookie']) served.mixed++; // Son pod est parti entre les deux.
        served[path.includes('Avant') ? 'avant' : 'apres']++;
      }
      await wait(2);
    }
  }
  const people = [opened(), opened(), arriving(), arriving()];
  await wait(300);
  const next = await start(t, join(folder, 'apres'), join(folder, 'avant'));
  while ((await ask(next.port, '/api/ready')).status !== 200) await wait(20);
  pods.push(next);
  next.listed = true;
  await wait(400);
  // Le pod s’en va : le répartiteur l’apprend un peu plus tard, et le signal n’arrive qu’après l’attente du manifeste (preStop).
  const [[code]] = await Promise.all([once(old.child, 'exit'), wait(200).then(() => { old.listed = false; }), wait(500).then(() => old.child.kill('SIGTERM'))]);
  await wait(300);
  running = false;
  await Promise.all(people);
  assert.deepEqual(refused, []);
  assert.equal(code, 0, 'l’ancien pod s’arrête proprement');
  assert.ok(served.avant > 0 && served.apres > 0, JSON.stringify(served));
});

test('une connexion gardée vers un pod qui s’arrête finit sur une réponse, pas sur un refus', { timeout: 30_000 }, async t => {
  const folder = await releases(t);
  const pod = await start(t, join(folder, 'avant'));
  const agents = Array.from({ length: 8 }, () => new Agent({ keepAlive: true, maxSockets: 1 }));
  t.after(() => agents.forEach(agent => agent.destroy()));
  const open = agent => ask(pod.port, '/api/auth/me', { agent });
  for (const { status } of await Promise.all(agents.map(open))) assert.equal(status, 200);
  const gone = once(pod.child, 'exit');
  pod.child.kill('SIGTERM');
  // Chacune parle sans pause jusqu’à la réponse qui annonce sa fermeture.
  await Promise.all(agents.map(async agent => {
    for (;;) {
      const { status, headers } = await open(agent);
      assert.equal(status, 200);
      if (headers.connection === 'close') return;
      await wait(5);
    }
  }));
  assert.equal((await ask(pod.port, '/api/ready')).status, 503, 'il ne se dit plus prêt');
  assert.deepEqual(await gone, [0, null]);
});

test('sans la copie des anciens fichiers, ou loin de son pod, une page perdrait les siens', { timeout: 60_000 }, async t => {
  const folder = await releases(t);
  const [old, bare, next] = await Promise.all([start(t, join(folder, 'avant')), start(t, join(folder, 'apres')), start(t, join(folder, 'apres'), join(folder, 'avant'))]);
  assert.equal((await ask(bare.port, `/assets/${names.avant}`)).status, 404);
  assert.equal((await ask(old.port, `/assets/${names.apres}`)).status, 404, 'd’où le cookie qui garde une page neuve sur son pod');
  const kept = await ask(next.port, `/assets/${names.avant}`);
  assert.deepEqual([kept.status, kept.body, kept.headers['cache-control']], [200, '// avant', 'public, max-age=31536000, immutable']);
  assert.match(kept.headers['content-type'], /javascript/u);
  assert.match(kept.headers['content-security-policy'], /default-src 'self'/u);
  assert.deepEqual([(await ask(next.port, '/')).body, (await ask(next.port, '/sw.js')).body], [page(names.apres), '// apres']);
  assert.equal((await ask(next.port, `/assets/${names.avant}`, { method: 'HEAD' })).status, 200);
  // Ce fichier n’existe que dans l’ancienne version, hors de ses fichiers d’interface.
  assert.equal((await ask(old.port, '/seul-avant.txt')).status, 200);
  for (const path of ['/seul-avant.txt', '/assets/../seul-avant.txt', '/assets/..%2fseul-avant.txt', '/assets/%2e%2e%2fseul-avant.txt', '/assets/x/..%2f..%2fseul-avant.txt', '/assets/absent-AAAAAAAA.js']) {
    assert.equal((await ask(next.port, path)).status, 404, path);
  }
});

test('le dossier d’avant est vérifié au démarrage, et n’ouvre que ses fichiers', async t => {
  const folder = await releases(t);
  assert.equal(previousStaticRoot(undefined), null);
  for (const wrong of ['avant', join(folder, 'absent'), folder]) assert.throws(() => previousStaticRoot(wrong), /CANEVIF_PREVIOUS_STATIC/u);
  const root = previousStaticRoot(join(folder, 'avant'));
  assert.equal(previousAsset(root, `/assets/${names.avant}`), join(root, 'assets', names.avant));
  for (const path of ['/index.html', '/sw.js', '/assets', '/assets/', '/assets/../index.html', '/assets/../../apres/index.html', '/assetsX/a.js']) assert.equal(previousAsset(root, path), null, path);
});

test('une page ne s’annonce dépassée qu’après deux relevés de suite qui nomment la même autre version', () => {
  const [before, after] = Object.values(names).map(name => releaseAssets(page(name)));
  assert.deepEqual(after, ['/assets/index-ApresBB2.js']);
  assert.deepEqual(releaseAssets('<h1>Application is not available</h1>'), []);
  const loaded = [...before, '/assets/BoardChart-CCCCCCC3.js'];
  assert.equal(otherRelease(before, loaded), null, 'une page qui a chargé d’autres fichiers reste à jour');
  const other = otherRelease(after, loaded);
  const seen = createReleaseWatch();
  assert.deepEqual([other, null, other, 'une autre encore', other, other].map(seen), [false, false, false, false, false, true]);
});
