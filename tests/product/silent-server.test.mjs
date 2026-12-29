/** Une demande partie vers un serveur éteint, que personne ne refuse : la page la renvoie une fois, sans jamais doubler une écriture. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { reach } from '../../src/error-text.ts';

const brief = { again: 150, grace: 300, last: 300, longest: 600 };

/** `mute` : les premières demandes restent sans réponse. `path` garde la forme que voit la page. */
async function service(t, mute, delay = 0) {
  const asked = Object.assign([], { stopped: 0 });
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const part of request.setEncoding('utf8')) body += part;
    asked.push({ method: request.method, path: request.url, body });
    if (asked.length > mute) setTimeout(() => response.end('oui'), delay);
    response.on('close', () => { if (!response.writableFinished) asked.stopped++; });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const real = globalThis.fetch;
  globalThis.fetch = (path, init) => real(`http://127.0.0.1:${server.address().port}${path}`, init);
  t.after(() => { globalThis.fetch = real; server.closeAllConnections(); server.close(); });
  return asked;
}
const creation = requestId => ({ method: 'POST', body: JSON.stringify({ name: 'Copie', ...(requestId && { requestId }) }) });

test('a reading left unanswered starts again once, on its own', async t => {
  const asked = await service(t, 1);
  assert.equal(await (await reach('/api/boards', { method: 'GET' }, brief)).text(), 'oui');
  assert.equal(asked.length, 2);
});

test('a creation the server recognizes is sent again with the same identifier, and only then', async t => {
  const asked = await service(t, 1);
  for (const path of ['/api/boards', '/api/boards/un/comments']) {
    asked.length = 0;
    assert.equal((await reach(path, creation('identifiant'), brief)).status, 200, path);
    assert.equal(asked.length, 2, path);
    assert.equal(asked[0].body, asked[1].body);
  }
});

test('any other write is never sent twice', async t => {
  const asked = await service(t, Infinity);
  for (const [path, init] of [['/api/boards', creation()], ['/api/boards/un/share', creation('identifiant')], ['/api/boards/un', { method: 'DELETE' }], ['/api/boards/un', { method: 'PATCH', body: '{}' }]]) {
    asked.length = 0;
    await assert.rejects(reach(path, { ...init, signal: AbortSignal.timeout(500) }, brief), { name: 'TimeoutError' });
    assert.equal(asked.length, 1, path);
  }
});

test('silent twice, a reading fails with a sentence; a closed page stops it at once', async t => {
  const asked = await service(t, Infinity);
  await assert.rejects(reach('/api/boards', {}, brief), { name: 'TimeoutError', message: /ne répond pas/u });
  assert.equal(asked.length, 2);
  const page = new AbortController();
  const waiting = reach('/api/boards', { signal: page.signal }, brief);
  setTimeout(() => page.abort(), 50);
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal(asked.length, 3);
});

test('a slow answer still arrives: the first reading is never cut, whoever set a limit', async t => {
  const asked = await service(t, 0, 240);
  const answer = await reach('/api/boards', { signal: AbortSignal.timeout(300) }, brief);
  assert.equal(await answer.text(), 'oui');
  assert.equal(asked.length, 2, 'le second essai partait');
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(asked.stopped, 1, 'et s’arrête');
});

test('the server gone meanwhile, the wait ends soon after the second attempt', async t => {
  await service(t, Infinity);
  const real = globalThis.fetch;
  let count = 0;
  globalThis.fetch = (path, init) => ++count === 1 ? real(path, init) : Promise.reject(new TypeError('fetch failed'));
  const from = performance.now();
  await assert.rejects(reach('/api/boards', { signal: AbortSignal.timeout(5000) }, brief), { name: 'TypeError', message: /ne répond pas/u });
  assert.ok(performance.now() - from < 1000);
});

test('a stopping server refuses the second attempt but still answers the first, which wins', async t => {
  for (const refusal of [() => new Response('', { status: 503 }), () => new Response('', { status: 429 }), () => { throw new TypeError('fetch failed'); }]) {
    await t.test(async inner => {
      await service(inner, 0, 300);
      const real = globalThis.fetch;
      let count = 0;
      globalThis.fetch = async (path, init) => ++count === 1 ? real(path, init) : refusal();
      assert.equal(await (await reach('/api/boards', {}, brief)).text(), 'oui');
      assert.equal(count, 2);
    });
  }
});

test('refused twice, the refusal is told as it came; a wait without any limit of its own still ends', async t => {
  await service(t, Infinity);
  const real = globalThis.fetch;
  let count = 0;
  globalThis.fetch = async (path, init) => ++count === 1 ? real(path, init) : new Response('', { status: 503 });
  assert.equal((await reach('/api/boards', {}, brief)).status, 503);
  globalThis.fetch = real;
  await assert.rejects(reach('/api/boards', { signal: new AbortController().signal }, brief), { name: 'TimeoutError' });
  await assert.rejects(reach('/api/boards', { signal: AbortSignal.abort() }, brief), { name: 'AbortError' });
});
