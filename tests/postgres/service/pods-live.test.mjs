/** Deux serveurs complets sur la même base, sous le réglage d’essai : des pages ouvertes, un pod figé, isolé ou tué, et rien de confirmé ne se perd. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, test } from 'node:test';
import { account, connectBoard, request } from '../../product/support.mjs';
import { holder, page, serve, status, stored, workshop } from './pod-servers.mjs';
import { query, serviceBase, until } from './support.mjs';

const options = { timeout: 90_000 };
describe('pods, serveur complet', { concurrency: 2 }, () => {
  test('un pod sans clé commune ne démarre pas, et le dit', options, async t => {
    const base = await serviceBase(t);
    await assert.rejects(serve(t, base.address(), 'pod-a', { CANEVIF_KEYS: undefined }), /CANEVIF_KEYS : plusieurs pods partagent des clés/u);
  });

  test('un tableau ouvert sur un pod se sert aussi par l’autre, sans rien dire à qui n’y a pas droit ; il passe à l’autre une fois fermé', options, async t => {
    const { base, servers: [a, b], people, board } = await workshop(t);
    const live = connectBoard(a.url, board, people[0].cookie);
    await live.open;
    await live.next(({ type }) => type === 'snapshot');
    assert.equal(await holder(base, board), 'pod-a');
    assert.equal(await status(b, board, people[1].cookie), 101);
    assert.equal(await holder(base, board), 'pod-a');
    const stranger = await account(b.url, 'Ana');
    assert.equal(await status(b, board, stranger.cookie), 404);
    assert.equal(await status(b, randomUUID(), stranger.cookie), 404);
    // Ouvert ici, ouvert ailleurs ou inexistant : une écriture d’une personne sans droit reçoit la même réponse.
    const ask = (server, target) => request(server.url, `/api/boards/${target}/comments`, { cookie: stranger.cookie, method: 'POST', body: { text: 'Bonjour', x: 0, y: 0 } });
    const answers = [await ask(a, board), await ask(b, board), await ask(a, randomUUID()), await ask(b, randomUUID())].map(({ status: code, data: said }) => ({ code, said }));
    for (const answer of answers) assert.deepEqual(answer, answers[0]);
    assert.equal(answers[0].code, 404);
    live.socket.close();
    await until(async () => await holder(base, board) === undefined);
    assert.equal(await status(b, board, people[1].cookie), 101);
    assert.equal(await holder(base, board), 'pod-b');
    a.child.kill('SIGTERM');
    assert.deepEqual(await once(a.child, 'exit'), [0, null], a.child.said);
    assert.deepEqual(await query(base.name, 'SELECT name FROM cv_pods'), [{ name: 'pod-b' }]);
  });

  for (const [what, act] of [
    ['figé', async ({ servers: [a] }) => { a.child.kill('SIGSTOP'); return () => a.child.kill('SIGCONT'); }],
    ['isolé de la base', async ({ link }) => { await link.cut(); return () => link.restore(); }],
    ['tué', async ({ servers: [a] }) => { a.child.kill('SIGKILL'); return () => {}; }],
  ]) test(`pod ${what} : les pages passent à l’autre et rien de confirmé ne se perd`, options, async t => {
    const scene = await workshop(t, { through: what.startsWith('isolé') });
    const { base, servers, people, board } = scene;
    // Le tableau s’ouvre d’abord sur le premier pod, celui qui va faillir.
    const first = connectBoard(servers[0].url, board, people[0].cookie);
    await first.open;
    const pages = people.map(({ cookie }) => page(servers, board, cookie, { patience: 1500 }));
    await until(() => pages.every(({ confirmed }) => confirmed.size > 10));
    first.socket.close();
    assert.equal(await holder(base, board), 'pod-a');
    const before = pages.map(({ confirmed }) => confirmed.size);
    const undo = await act(scene);
    const since = performance.now();
    await until(async () => await holder(base, board) === 'pod-b', 20_000);
    await until(() => pages.every(({ confirmed }, index) => confirmed.size > before[index] + 10), 20_000);
    t.diagnostic(`les deux pages écrivent de nouveau ${Math.round(performance.now() - since)} ms après`);
    await undo();
    await pause(2500);
    for (const item of pages) await item.stop();
    assert.equal(await holder(base, board), 'pod-b');
    const kept = await stored(base, board);
    for (const { confirmed } of pages) for (const id of confirmed) assert.ok(kept.has(id), 'écriture confirmée perdue');
  });
});
