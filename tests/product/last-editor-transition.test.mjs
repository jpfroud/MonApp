import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createStore } from '../../server/store.mjs';
import { missingRelease, releaseModule, releaseRollingWorker, startRelease } from './previous-release.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

// Les vrais serveurs précédents, pris dans l’historique, sur la même base que celui-ci.
const releases = ['7d206f30', '7fd81eda'];
const current = fileURLToPath(new URL('../support/rolling-release-worker.mjs', import.meta.url));
const hiddenName = 'Zélie Secrète';
const line = [{ x: 0, y: 0 }, { x: 120, y: 60 }];

/** Une base écrite par la version précédente, et des demandes adressées au serveur du moment. */
async function fixture(t, commit) {
  const database = await temporaryDatabase();
  const stops = [];
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(live => live.close()));
    await Promise.all(stops.reverse().map(stop => stop()));
    await database.close();
  });
  const { createStore: createPrevious } = await releaseModule(commit, 'store.mjs');
  createPrevious(database.path).close();
  const dist = join(dirname(database.path), 'dist');
  await mkdir(join(dist, 'assets'), { recursive: true });
  let url;
  const f = { path: database.path, stops, use(app) { ({ url } = app); return app; },
    /** Le successeur prend le relais du processus en service, par la socket privée. */
    async handover(worker) {
      const child = fork(worker, [database.path, dist], { execArgv: [], env: { PATH: process.env.PATH }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
      const stopped = once(child, 'exit');
      stops.push(async () => { child.kill('SIGTERM'); await stopped; });
      const port = await Promise.race([once(child, 'message').then(([message]) => message.port), stopped.then(([code]) => Promise.reject(new Error(`Arrêt ${code}`)))]);
      url = `http://127.0.0.1:${port}`;
      assert.equal((await request(url, '/api/ready')).status, 200);
    },
    async people() { [f.owner, f.author] = await Promise.all(['Nour', hiddenName].map(name => account(url, name))); },
    send: (user, path, method = 'GET', body) => request(url, path, { cookie: user.cookie, method, body, headers: { Origin: url, Connection: 'close', 'X-MonApp-Account': user.id } }),
    async ok(...args) { const { status, data } = await f.send(...args); assert.ok(status < 300, `${args[1]} : ${status} ${JSON.stringify(data)}`); return data; },
    async board() {
      const { board: { id } } = await f.ok(f.owner, '/api/boards/import', 'POST', { name: 'Bascule', objects: [
        { id: 'fleche', type: 'arrow', x: 0, y: 0, w: 120, h: 60, points: line }, { id: 'titre', type: 'text', text: 'Titre', x: 200, y: 0, w: 160, h: 60 }] });
      Object.assign(f, { id, board: `/api/boards/${id}` });
      await f.ok(f.owner, `${f.board}/share`, 'POST', { email: f.author.email, role: 'editor' });
      f.known = Object.fromEntries((await f.objects()).map(({ id, type }) => [type, id]));
    },
    objects: async () => (await f.ok(f.owner, f.board)).objects,
    /** Une manche anonyme révélée par le serveur du moment ; rend les objets nés d’elle. */
    async round(y) {
      const before = new Set((await f.objects()).map(({ id }) => id));
      const step = (user, body) => f.ok(user, `${f.board}/private-workshop`, 'POST', body);
      const { round: { id: roundId } } = await step(f.owner, { action: 'start', anonymous: true, allowOthersToClose: false });
      for (const [index, draft] of [{ text: 'Post-it' }, { text: 'Texte', object: { type: 'text', w: 160, h: 60 } }, { text: 'Forme', object: { type: 'rect', w: 160, h: 90 } },
        { text: '', object: { type: 'arrow', w: 143, h: 0, points: [{ x: 0, y: 0 }, { x: 143, y: 0 }] } }].entries()) {
        await step(f.author, { action: 'save-note', roundId, noteId: `n${index}`, x: 100 + index * 220, y, ...draft });
      }
      await step(f.owner, { action: 'close', roundId });
      const revealed = (await f.objects()).filter(({ id }) => !before.has(id));
      assert.deepEqual(revealed.map(({ type }) => type).sort(), ['arrow', 'rect', 'sticky', 'text']);
      return revealed;
    },
    async live(user) {
      const live = connectBoard(url, f.id, user.cookie, [['account', user.id], ['noteEditors', '1'], ['nativeObjectEditors', '1'], ['objectEditors', '1'],
        ['textBackgrounds', '1'], ['colorBatches', '1']]);
      sockets.push(live);
      await live.open;
      const snapshot = await live.next(({ type }) => type === 'snapshot');
      return { live, snapshot, async write(body) {
        const op = { id: randomUUID(), ...body };
        const answer = await live.answer({ type: 'op', op, draftScope: snapshot.draftScope }, event => (event.op?.id ?? event.opId) === op.id);
        assert.equal(answer.type, 'op', JSON.stringify(answer));
      } };
    },
    /** La personne cachée corrige ses objets, puis les retire et les rétablit. */
    async rework(objects, stroke) {
      const { live, write } = await f.live(f.author);
      for (const { id } of objects) await write({ kind: 'update', objectId: id, patch: { stroke } });
      for (const object of objects) {
        await write({ kind: 'delete', objectId: object.id });
        await write({ kind: 'create', object });
        await write({ kind: 'update', objectId: object.id, patch: { stroke, opacity: 0.9 } });
      }
      await live.close();
    },
    async editors(query) { return (await f.ok(f.owner, `${f.board}/note-last-editors${query}`)).editors; },
    /** Aucune lecture de cette version ne nomme quelqu’un pour ces objets. */
    async anonymous(objects) {
      const { revision, draftScope } = await f.ok(f.owner, f.board);
      const ids = objects.map(({ id }) => id);
      await f.ok(f.owner, `${f.board}/note-last-editors`, 'PUT', { ids, show: true, observedRevision: revision, draftScope });
      for (const query of ['', '?badges=1', '?badges=all', '?objects=1', '?objects=all']) {
        const editors = (await f.editors(query)).filter(({ objectId }) => ids.includes(objectId));
        assert.ok(editors.length > 0 && editors.every(({ kind }) => kind === 'anonymous'), `${query} ${JSON.stringify(editors)}`);
        if (query.endsWith('=all')) assert.equal(editors.length, objects.length);
      }
      for (const { id, type } of objects) {
        const { editor } = await f.ok(f.owner, `${f.board}/note-last-editors/${id}?observedRevision=${revision}${{ sticky: '', arrow: '&objects=all' }[type] ?? '&objects=1'}`);
        assert.equal(editor.kind, 'anonymous', type);
      }
    },
    named: async objectId => (await f.editors('?objects=all')).find(editor => editor.objectId === objectId)?.name,
    sound() {
      const db = new DatabaseSync(database.path);
      try {
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
        assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
      } finally { db.close(); }
    } };
  return f;
}

for (const commit of releases) {
  test(`handover from ${commit}, back to it and forward again, never names an anonymous author`,
    { skip: process.platform !== 'linux' ? 'Linux' : missingRelease(commit), timeout: 90_000 }, async t => {
      const f = await fixture(t, commit);
      const previous = await releaseRollingWorker(commit);
      await f.handover(previous);
      await f.people();
      await f.board();
      const first = await f.round(400);

      // Une bascule n’exécute aucune reprise : la lecture seule doit suffire.
      await f.handover(current);
      await f.rework(first, '#101010');
      await f.anonymous(first);
      const { live, snapshot, write } = await f.live(f.author);
      await write({ kind: 'update', objectId: f.known.arrow, patch: { stroke: '#123456' } });
      assert.equal(await f.named(f.known.arrow), hiddenName);
      assert.equal(snapshot.colorBatches, true);
      const second = await f.round(700);

      const closed = once(live.socket, 'close');
      await f.handover(previous);
      assert.equal((await closed)[0], 1012);
      // La version précédente lit tout ce que la nouvelle a écrit, et continue d’écrire.
      const ids = new Set((await f.objects()).map(({ id }) => id));
      for (const { id } of [...first, ...second]) assert.ok(ids.has(id));
      await f.ok(f.owner, `${f.board}/history`);
      for (const query of ['', '?badges=1', '?objects=1']) {
        const editors = (await f.editors(query)).filter(({ objectId }) => second.some(({ id }) => id === objectId));
        assert.ok(editors.every(({ kind }) => kind === 'anonymous'), query);
      }
      await f.rework([...first, ...second], '#202020');
      const back = await f.live(f.owner);
      await back.write({ kind: 'update', objectId: f.known.arrow, patch: { stroke: '#654321' } });
      const third = await f.round(1000);

      await f.handover(current);
      assert.equal(await f.named(f.known.arrow), undefined);
      await f.anonymous([...first, ...second, ...third]);
      await f.rework([...first, ...second, ...third], '#303030');
      await f.anonymous([...first, ...second, ...third]);
      f.sound();
    });

  test(`a base of ${commit} is resumed whole or not at all, then ${commit} reads it again`, { skip: missingRelease(commit), timeout: 60_000 }, async t => {
    const f = await fixture(t, commit);
    let app = f.use(await startRelease(commit, f.path, { staticDir: null }));
    f.stops.push(() => app.close());
    await f.people();
    await f.board();
    const revealed = await f.round(400);
    const before = await f.objects();
    await app.close();

    const db = new DatabaseSync(f.path);
    f.stops.push(() => db.close());
    const marked = () => db.prepare('SELECT object_id AS id FROM board_anonymous_note_attributions ORDER BY id').all().map(({ id }) => id);
    const kept = marked();
    assert.ok(kept.length < revealed.length);
    // Un arrêt au milieu de la reprise : les objets sont écrits, pas encore sa marque.
    db.exec(`CREATE TRIGGER coupure BEFORE INSERT ON board_note_attribution_migrations BEGIN SELECT RAISE(ABORT, 'coupure'); END`);
    assert.throws(() => createStore(f.path).close(), /coupure/u);
    assert.deepEqual(marked(), kept);
    db.exec('DROP TRIGGER coupure');
    for (let start = 0; start < 2; start++) {
      createStore(f.path).close();
      assert.deepEqual(marked(), revealed.map(({ id }) => id).sort());
      assert.equal(db.prepare('SELECT count(*) AS n FROM board_note_attribution_migrations').get().n, 2);
    }

    app = f.use(await startServer(f.path, { staticDir: null }));
    await f.rework(revealed, '#101010');
    await f.anonymous(revealed);
    await app.close();
    app = f.use(await startRelease(commit, f.path, { staticDir: null }));
    assert.deepEqual((await f.objects()).map(({ id }) => id).sort(), before.map(({ id }) => id).sort());
    // Les objets repris restent anonymes pour elle aussi, même corrigés par leur auteur.
    await (await f.live(f.author)).write({ kind: 'update', objectId: revealed.find(({ type }) => type === 'rect').id, patch: { stroke: '#404040' } });
    assert.equal(JSON.stringify(await Promise.all(['', '?badges=1', '?objects=1'].map(f.editors))).includes(hiddenName), false);
    f.sound();
  });
}
