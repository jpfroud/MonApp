import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { createServer, get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { apiOrigin, createMuralClient, muralOrigins } from '../../tools/mural-export/client.mjs';
import { exportMurals } from '../../tools/mural-export/export.mjs';
import { isPublicAddress, publicLookup } from '../../tools/mural-export/public-image.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** Faux Mural, d’après la documentation publique. Aucune donnée réelle, aucune adresse extérieure. */
async function fakeMural(t) {
  const state = { requests: [], updated: { m1: 1, '../m2': 1 }, fail: new Map(), imageStatus: 200, brokenImage: true, token: 'jeton-1' };
  const server = createServer(async (incoming, response) => {
    const url = new URL(incoming.url, 'http://localhost');
    const path = decodeURIComponent(url.pathname).replace('/api/public/v1', '');
    state.requests.push({ path, authorization: incoming.headers.authorization, query: Object.fromEntries(url.searchParams) });
    const send = (status, body, headers = {}) => { response.writeHead(status, { 'Content-Type': 'application/json', ...headers }); response.end(JSON.stringify(body)); };
    if (path.startsWith('/img/')) {
      if (state.imageStatus !== 200) return send(state.imageStatus, {}, { Location: '/ailleurs' });
      response.writeHead(200, { 'Content-Type': 'text/html' });
      return response.end(path === '/img/page' && state.brokenImage ? '<html>' : png);
    }
    if (path === '/authorization/oauth2/token') {
      let body = '';
      for await (const chunk of incoming) body += chunk;
      state.tokenRequest = new URLSearchParams(body);
      return send(200, { access_token: state.token, refresh_token: 'renouvellement-secret', expires_in: 900 });
    }
    const failure = state.fail.get(path)?.shift();
    if (failure) return send(failure.status, { code: 'X', message: 'détail à ne pas recopier' }, failure.headers);
    if (path === '/enterprise/v1/reports/murals') {
      return send(200, { data: [{ muralId: 'm1' }, { muralId: 'autre', muralName: 'Réservé', ownerIdEmail: 'proprio@example.com', deleted: false }, { muralId: 'vieux', deleted: 'true' }] });
    }
    if (incoming.headers.authorization !== `Bearer ${state.token}`) return send(401, { code: 'TOKEN_EXPIRED' });
    const brief = id => ({ id, title: `Titre ${id}`, workspaceId: 'w1', roomId: 7, status: 'active', updatedOn: state.updated[id], sharingSettings: { link: 'https://lien-prive.example.com' } });
    const image = name => `http://127.0.0.1:${server.address().port}/img/${name}?signature=adresse-signee`;
    if (path === '/workspaces') return send(200, { value: [{ id: 'w1', name: 'Espace' }] });
    if (path === '/workspaces/w1/rooms') return send(200, { value: [{ id: 7, name: 'Salon', type: 'private', confidential: false }] });
    if (path === '/workspaces/w1/murals') {
      if (url.searchParams.get('status') === 'archived') return send(200, { value: [] });
      return url.searchParams.get('next') ? send(200, { value: state.gone ? [] : [brief('../m2')] }) : send(200, { value: [brief('m1')], next: 'suite' });
    }
    const [, id, part] = /^\/murals\/(m1|\.\.\/m2)(?:\/(.+))?$/u.exec(path) ?? [];
    if (!id) return send(404, { code: 'NOT_FOUND' });
    if (!part) return send(200, { value: brief(id) });
    if (part === 'widgets') return send(200, { value: [{ id: 'note', type: 'sticky note', text: id, futur: image('x'), style: { bold: true, fond: image('x') } }, null, { id: 'doc', type: 'file', link: image('x'), url: image('x') }, { id: 'img', type: 'image', url: image('ok'), link: 'https://example.com/choisi' }, { id: 'faux', type: 'image', url: image('page') }] });
    if (part === 'widgets/img') return send(200, { value: { id: 'img', type: 'image', url: image('ok') } });
    if (part === 'voting-sessions') return send(200, { value: [{ id: 'v', title: 'Vote' }] });
    if (part === 'voting-sessions/v/results') return send(200, { value: [{ widgetId: 'note', totalVotes: 2 }] });
    if (part === 'users') return send(200, { value: [{ type: 'member', id: 'u', email: 'ada@example.com', avatar: 'x', permissions: { owner: true } }] });
    return send(200, { value: [] });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const folder = await mkdtemp(join(tmpdir(), 'mural-export-'));
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(folder, { recursive: true, force: true }); });
  return { state, folder, origin: `http://127.0.0.1:${server.address().port}` };
}

async function contents(folder) {
  const names = (await readdir(folder, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
  return Promise.all(names.map(async name => ({ name, text: await readFile(name, 'latin1') })));
}

test('l’export reprend après une coupure, ne relit que ce qui a changé et ne garde aucun accès', async t => {
  const { state, folder, origin } = await fakeMural(t);
  const waits = [];
  let renewals = 0;
  let token = 'expiré';
  const client = createMuralClient({ origin, authorization: () => `Bearer ${token}`, renew: async () => { renewals += 1; token = 'jeton-1'; }, wait: async delay => { waits.push(delay); }, now: () => 1_000_000 });
  const enterprise = createMuralClient({ origin, authorization: () => 'apikey cle-entreprise', wait: async () => {} });
  const lines = [];
  const run = () => exportMurals({ client, enterprise, folder, log: line => lines.push(line) });

  // Le premier tableau passe, le second se coupe : le premier n’est pas relu ensuite.
  state.fail.set('/murals/../m2/widgets', Array.from({ length: 6 }, () => ({ status: 503 })));
  state.fail.set('/murals/m1/tags', [{ status: 429, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '1030' } }, { status: 403 }]);
  assert.deepEqual(await run(), { murals: 2, saved: 1, unchanged: 0, failed: 1, incomplete: 1, unreachable: 1 });
  assert.equal(renewals, 1);
  assert.ok(waits.includes(30_000));
  const index1 = JSON.parse(await readFile(join(folder, 'export.json'), 'utf8'));
  const saved = async directory => JSON.parse(await readFile(join(folder, 'murals', directory, 'mural.json'), 'utf8'));
  assert.deepEqual((await saved(index1.murals[0].directory)).missing.map(({ part }) => part), ['étiquettes', 'image']);

  // Incomplet : repris même sans modification, jusqu’à ce que tout soit là.
  state.brokenImage = false;
  assert.deepEqual(await run(), { murals: 2, saved: 2, unchanged: 0, failed: 0, incomplete: 0, unreachable: 1 });
  state.requests.length = 0;
  assert.deepEqual(await run(), { murals: 2, saved: 0, unchanged: 2, failed: 0, incomplete: 0, unreachable: 1 });
  assert.equal(state.requests.some(({ path }) => path.startsWith('/murals/')), false);

  const index = JSON.parse(await readFile(join(folder, 'export.json'), 'utf8'));
  assert.deepEqual(index.unreachable.map(({ id, ownerEmail }) => [id, ownerEmail]), [['autre', 'proprio@example.com']]);
  assert.ok(index.murals.every(({ directory, state: saved }) => /^[\da-f]{32}$/u.test(directory) && saved === 'saved'));
  const first = await saved(index.murals[0].directory);
  assert.deepEqual(Object.keys(first.images), ['img', 'faux']);
  assert.equal(first.widgets.find(({ id }) => id === 'img').link, 'https://example.com/choisi');
  assert.deepEqual(first.widgets[0], { id: 'note', type: 'sticky note', text: 'm1', style: { bold: true } });
  assert.equal(first.votes[0].results[0].totalVotes, 2);
  assert.deepEqual(first.users[0], { type: 'member', id: 'u', email: 'ada@example.com', permissions: { owner: true } });

  // Un seul tableau modifié : lui seul est relu, et son image déjà là n’est pas redemandée.
  state.updated.m1 = 2;
  state.requests.length = 0;
  assert.equal((await run()).unchanged, 1);
  assert.equal(state.requests.some(({ path }) => path === '/img/ok' || path.startsWith('/murals/../m2')), false);

  // Une image manquante sur le disque est reprise ; une image injoignable n’arrête pas les tableaux suivants.
  await rm(join(folder, 'murals', index.murals[1].directory, 'images'), { recursive: true });
  state.imageStatus = 302;
  assert.deepEqual([(await run()).incomplete, (await saved(index.murals[1].directory)).missing.length], [1, 2]);
  state.imageStatus = 200;
  assert.equal((await run()).incomplete, 0);

  // Un tableau qui n’est plus dans la liste est signalé, sans perdre son dossier.
  state.gone = true;
  await run();
  assert.deepEqual(JSON.parse(await readFile(join(folder, 'export.json'), 'utf8')).murals.map(entry => entry.state), ['saved', 'absent']);

  for (const { name, text } of await contents(folder)) {
    assert.doesNotMatch(text, /jeton-1|cle-entreprise|adresse-signee|lien-prive|détail à ne pas/u, name);
    assert.equal(name.endsWith('.tmp'), false);
  }
  assert.doesNotMatch(lines.join('\n'), /Titre|jeton|@/u);
});

test('l’accès ne part ni vers une image, ni vers une autre adresse', async t => {
  const { state, origin } = await fakeMural(t);
  const client = createMuralClient({ origin, authorization: () => 'Bearer jeton-1', wait: async () => {} });
  await client.image(`${origin}/img/ok`);
  assert.equal(state.requests.at(-1).authorization, undefined);
  assert.equal(apiOrigin(undefined, muralOrigins.public), 'https://app.mural.co');
  for (const address of ['https://example.com', 'http://app.mural.co', 'http://10.0.0.1', 'x']) assert.throws(() => apiOrigin(address, muralOrigins.public));
  const real = createMuralClient({ origin: muralOrigins.public, authorization: () => 'Bearer x', wait: async () => assert.fail('aucune demande ne doit partir') });
  for (const address of ['http://images.example.com/a', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://169.254.169.254/a', 'https://serveur.internal/a', 'https://a:b@example.com/', 'file:///etc/passwd', `${origin}/img/ok`]) {
    await assert.rejects(real.image(address), { code: 'IMAGE_ADDRESS' });
  }
});

test('un nom public qui désigne une machine interne est refusé au moment de la connexion', async () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '100.64.0.1', '169.254.169.254', '172.31.0.1', '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', '0.0.0.0',
    '::1', '::', 'fe80::1', 'fe80::1%eth0', 'fd00::1', 'ff02::1', '::ffff:10.0.0.1', '::ffff:8.8.8.8', '2001::1', '2001:db8::1', '2002:a00:1::', '64:ff9b::10.0.0.1', '64:ff9b::a9fe:a9fe', '64:ff9b::', '64:ff9b:1::1', 'x']) {
    assert.equal(isPublicAddress(address), false, address);
  }
  for (const address of ['8.8.8.8', '172.32.0.1', '2606:4700:4700::1111', '64:ff9b::8.8.8.8']) assert.equal(isPublicAddress(address), true, address);

  const answers = [[{ address: '10.0.0.8', family: 4 }], [{ address: '8.8.8.8', family: 4 }, { address: '::1', family: 6 }], []];
  for (const addresses of answers) {
    let asked = 0;
    const client = createMuralClient({ origin: muralOrigins.public, authorization: () => 'Bearer x', wait: async () => assert.fail('un refus ne se retente pas'),
      resolve: (hostname, options, callback) => { asked += 1; assert.equal(hostname, 'images.example.com'); callback(null, addresses); } });
    await assert.rejects(client.image('https://images.example.com/a'), { code: 'IMAGE_ADDRESS' });
    assert.equal(asked, 1);
  }
  const given = [{ address: '8.8.8.8', family: 4 }];
  const lookup = publicLookup(() => new Error('refus'), (hostname, options, callback) => callback(null, given));
  assert.deepEqual(await new Promise(resolve => lookup('a.example', { all: true }, (error, value) => resolve(value))), given);
  assert.equal(await new Promise(resolve => lookup('a.example', {}, (error, value) => resolve(value))), '8.8.8.8');
});

test('une image qui refuse l’accès n’arrête ni l’export ni les tableaux suivants', async t => {
  const { state, folder, origin } = await fakeMural(t);
  state.imageStatus = 401;
  const client = createMuralClient({ origin, authorization: () => 'Bearer jeton-1', wait: async () => {}, renew: async () => assert.fail('l’accès à Mural n’est pas en cause') });
  const total = await exportMurals({ client, folder });
  assert.deepEqual([total.saved, total.incomplete, total.failed], [2, 2, 0]);
});

test('la commande demande l’accord de l’organisation, se connecte par le navigateur et tait ses secrets', { timeout: 30_000 }, async t => {
  const { state, folder, origin } = await fakeMural(t);
  const script = fileURLToPath(new URL('../../tools/mural-export/index.mjs', import.meta.url));
  const start = (...values) => {
    const child = spawn(process.execPath, [script, '--dossier', folder, '--api-essai', origin, ...values], { env: { PATH: process.env.PATH, MURAL_CLIENT_ID: 'client', MURAL_CLIENT_SECRET: 'secret-client' } });
    let output = '';
    const watchers = [];
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', data => { output += data; watchers.forEach(check => check()); });
    return { exit: new Promise(resolve => child.once('close', resolve)), output: () => output,
      match: pattern => new Promise(resolve => { const check = () => { const found = pattern.exec(output); if (found) resolve(found); }; watchers.push(check); check(); }) };
  };
  const refused = start();
  assert.equal(await refused.exit, 1);
  assert.match(refused.output(), /conditions de Mural/u);
  assert.equal(state.requests.length, 0);

  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const running = start('--conditions-lues', '--port', String(port));
  const [address] = await running.match(/http:\/\/127\.0\.0\.1:\d+\/api\/public\/v1\/authorization\/oauth2\/\?\S+/u);
  const page = new URL(address);
  assert.equal(page.searchParams.get('scope').includes('write'), false);
  const back = `http://127.0.0.1:${port}/retour`;
  assert.equal((await fetch(`${back}?code=vol&state=faux`)).status, 404);
  assert.equal(await new Promise((resolve, reject) => get({ host: '127.0.0.1', port, path: '//' }, response => resolve(response.statusCode)).on('error', reject)), 404);
  assert.equal((await fetch(`${back}?code=bon&state=${page.searchParams.get('state')}`)).status, 200);
  assert.equal(await running.exit, 0, running.output());
  assert.equal(state.tokenRequest.get('code'), 'bon');
  assert.match(running.output(), /2 tableaux enregistrés/u);
  for (const text of [running.output(), ...(await contents(folder)).map(file => file.text)]) assert.doesNotMatch(text, /secret-client|jeton-1|renouvellement-secret/u);
  if (process.platform !== 'win32') assert.equal((await stat(join(folder, 'export.json'))).mode & 0o077, 0);
});
