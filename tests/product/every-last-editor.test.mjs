import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { createStore } from '../../server/store.mjs';
import { manageAdministrators } from '../../server/manage-accounts.mjs';
import { accepted, visitorWorkshop } from '../support/visitor-guests.mjs';

// Un essai par façon de trahir un auteur caché. Le nom de cette personne ne doit sortir nulle part.
const hiddenName = 'Zélie Secrète';
const line = [{ x: 0, y: 0 }, { x: 120, y: 60 }];
const scene = [
  { id: 'zone', type: 'frame', text: 'Zone' }, { id: 'trait', type: 'line', points: line }, { id: 'fleche', type: 'arrow', points: line },
  { id: 'dessin', type: 'pen', points: line }, { id: 'liaison', type: 'connector', fromId: 'forme', toId: 'note' },
  { id: 'carte', type: 'card', text: 'Carte' }, { id: 'tableau', type: 'table', text: 'a\tb\nc\td' }, { id: 'code', type: 'code', text: 'let a;' },
  { id: 'texte', type: 'text', text: 'Texte' }, { id: 'forme', type: 'rect', text: 'Forme' }, { id: 'note', type: 'sticky', text: 'Note' },
].map((object, index) => ({ x: index * 200, y: 0, w: 160, h: 120, ...object }));
const edits = { zone: { fill: '#ddeeff' }, trait: { stroke: '#112233' }, fleche: { linePattern: 'dashed' }, dessin: { stroke: '#445566' }, liaison: { stroke: '#778899' },
  carte: { text: 'Carte revue' }, tableau: { opacity: 0.8 }, code: { opacity: 0.8 }, texte: { text: 'Texte revu' }, forme: { fill: '#ffeedd' }, note: { text: 'Note revue' } };

async function fixture(t, { administered = false } = {}) {
  const database = await temporaryDatabase();
  if (administered) {
    createStore(database.path).close();
    await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true, application: true });
  }
  const sockets = [];
  let app = await startServer(database.path, { secureCookies: false, staticDir: null });
  t.after(async () => { await Promise.all(sockets.map(live => live.close())); await app.close(); await database.close(); });
  const [owner, author, viewer] = await Promise.all(['Nour', hiddenName, 'Camille'].map(name => account(app.url, name)));
  const send = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body, headers: { Origin: app.url, ...(user && { 'X-MonApp-Account': user.id }) } });
  const ok = async (...args) => { const { status, data } = await send(...args); assert.ok(status < 300, `${args[1]} : ${status} ${JSON.stringify(data)}`); return data; };
  const { board: { id } } = await ok(owner, '/api/boards/import', 'POST', { name: 'Atelier', objects: scene });
  const path = `/api/boards/${id}`;
  for (const [user, role] of [[author, 'editor'], [viewer, 'viewer']]) await ok(owner, `${path}/share`, 'POST', { email: user.email, role });
  const f = { owner, author, viewer, path, id, send, ok, database: database.path,
    ids: Object.fromEntries((await ok(owner, path)).objects.map(object => [scene.find(({ x }) => x === object.x).id, object.id])),
    async restart(between) {
      await Promise.all(sockets.splice(0).map(live => live.close()));
      await app.close();
      const db = new DatabaseSync(database.path);
      try { between?.(db); } finally { db.close(); }
      app = await startServer(database.path, { secureCookies: false, staticDir: null });
    },
    async connect(user) {
      const live = connectBoard(app.url, id, user.cookie, [['account', user.id], ['noteEditors', '1'], ['objectEditors', '1']]);
      sockets.push(live);
      await live.open;
      const snapshot = await live.next(({ type }) => type === 'snapshot');
      const write = async body => {
        const op = { id: randomUUID(), ...body };
        const answer = await live.answer({ type: 'op', op, draftScope: snapshot.draftScope }, event => (event.op?.id ?? event.opId) === op.id);
        assert.equal(answer.type, 'op', JSON.stringify(answer));
        return answer.revision;
      };
      return { live, snapshot, write, update: (objectId, patch) => write({ kind: 'update', objectId, patch }) };
    },
    async badges(ids, show = true) {
      const { revision, draftScope } = await ok(owner, path);
      return send(owner, `${path}/note-last-editors`, 'PUT', { ids, show, observedRevision: revision, draftScope });
    },
    /** Ce que lit un membre, par les trois lectures : filtre, badge et fiche. */
    async read(objectId) {
      const [filter, badge, { revision }] = await Promise.all([ok(viewer, `${path}/note-last-editors?objects=all`), ok(viewer, `${path}/note-last-editors?badges=all`), ok(viewer, path)]);
      const card = await ok(viewer, `${path}/note-last-editors/${objectId}?observedRevision=${revision}${objectId === f.ids.note ? '' : '&objects=all'}`);
      const texts = JSON.stringify([filter, badge, card]);
      const name = editor => editor && (editor.name ?? editor.kind);
      return { texts, filter: name(filter.editors.find(editor => editor.objectId === objectId)), badge: name(badge.editors.find(editor => editor.objectId === objectId)), card: name(card.editor) };
    },
    /** Révèle un trait et un dessin écrits par la personne cachée. */
    async anonymousStrokes() {
      const round = (user, body) => ok(user, `${path}/private-workshop`, 'POST', body);
      const { round: { id: roundId } } = await round(owner, { action: 'start', anonymous: true, allowOthersToClose: false });
      for (const [noteId, object] of [['a', { type: 'arrow', w: 143, h: 0, color: '#33404b', points: [{ x: 143, y: 0 }, { x: 0, y: 0 }] }],
        ['b', { type: 'pen', w: 77, h: 31, color: '#7b52d3', strokeWidth: 4, points: [{ x: 0, y: 31 }, { x: 77, y: 12 }] }]]) {
        await round(author, { action: 'save-note', roundId, noteId, text: '', x: 100, y: 900, object });
      }
      await round(owner, { action: 'close', roundId });
      return (await ok(owner, path)).objects.filter(({ y }) => y >= 800);
    } };
  return f;
}

test('every type names who last changed its content, never who moved it', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const [owner, author] = [await f.connect(f.owner), await f.connect(f.author)];
  assert.equal(owner.snapshot.objectEditors, true);
  assert.equal((await f.badges(Object.values(f.ids))).status, 200);
  assert.deepEqual((await f.ok(f.viewer, `${f.path}/note-last-editors?badges=all`)).editors.map(({ kind }) => kind), scene.map(() => 'unknown'));
  for (const [name, patch] of Object.entries(edits)) await author.update(f.ids[name], patch);
  for (const [name, objectId] of Object.entries(f.ids)) if (name !== 'liaison') await owner.update(objectId, { y: 40 });
  // Un trait déplacé réécrit ses points ; remettre la même couleur ne change rien.
  await owner.update(f.ids.trait, { points: [{ x: 0, y: 0 }, { x: 160, y: 90 }] });
  await owner.update(f.ids.zone, { fill: '#DDEEFF' });
  for (const [name, objectId] of Object.entries(f.ids)) {
    const { texts, ...names } = await f.read(objectId);
    assert.deepEqual(names, { filter: hiddenName, badge: hiddenName, card: hiddenName }, name);
    assert.equal(texts.includes(f.author.id), false);
  }
  await owner.update(f.ids.zone, { text: 'Zone revue' });
  assert.equal((await f.read(f.ids.zone)).badge, 'Nour');

  // Les lectures d’avant ne changent pas de contenu.
  const older = await f.ok(f.viewer, `${f.path}/note-last-editors?badges=1`);
  assert.deepEqual(older.editors.map(({ objectId }) => objectId), [f.ids.note]);
  const four = (await f.ok(f.viewer, `${f.path}/note-last-editors?objects=1`)).editors.map(({ objectId }) => objectId).sort();
  assert.deepEqual(four, [f.ids.texte, f.ids.forme, f.ids.note].sort());

  assert.deepEqual((await f.badges(Object.values(f.ids), false)).data, { hasBadges: false });
  assert.deepEqual((await f.ok(f.viewer, `${f.path}/note-last-editors?badges=all`)).editors, []);
  const { revision, draftScope } = await f.ok(f.owner, f.path);
  assert.equal((await f.send(f.viewer, `${f.path}/note-last-editors`, 'PUT', { ids: [f.ids.zone], show: true, observedRevision: revision, draftScope })).status, 403);
});

test('private mode: nobody reads an author while a round is open', async t => {
  const f = await fixture(t);
  await (await f.connect(f.author)).update(f.ids.trait, edits.trait);
  await f.badges([f.ids.trait]);
  const { revision } = await f.ok(f.owner, f.path);
  await f.ok(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'start', anonymous: false, allowOthersToClose: false });
  for (const user of [f.owner, f.author, f.viewer]) {
    for (const query of ['?objects=all', '?badges=all', `/${f.ids.trait}?observedRevision=${revision}&objects=all`]) {
      const answer = await f.send(user, `${f.path}/note-last-editors${query}`);
      assert.equal(answer.status, 409, query);
      assert.equal(JSON.stringify(answer.data).includes(hiddenName), false);
    }
  }
  assert.equal((await f.badges([f.ids.trait], false)).status, 409);
});

test('anonymous round: a revealed object stays anonymous when its author, or a restoration, touches it', async t => {
  const f = await fixture(t);
  const strokes = await f.anonymousStrokes();
  assert.deepEqual(strokes.map(({ type }) => type).sort(), ['arrow', 'pen']);
  const author = await f.connect(f.author);
  const anonymous = async () => {
    await f.badges(strokes.map(({ id }) => id));
    for (const { id } of strokes) {
      const { texts, ...names } = await f.read(id);
      assert.deepEqual(names, { filter: 'anonymous', badge: 'anonymous', card: 'anonymous' });
      assert.equal(texts.includes(hiddenName), false);
    }
  };
  await anonymous();
  for (const { id } of strokes) await author.update(id, { stroke: '#101010' });
  await anonymous();
  for (const object of strokes) {
    await author.write({ kind: 'delete', objectId: object.id });
    await author.write({ kind: 'create', object });
    await author.update(object.id, { stroke: '#202020' });
  }
  await anonymous();
});

test('anonymous round revealed by the previous server: the secret is found again', async t => {
  const f = await fixture(t);
  const strokes = await f.anonymousStrokes();
  const ids = strokes.map(({ id }) => id);
  const forget = db => { for (const id of ids) assert.equal(db.prepare('DELETE FROM board_anonymous_note_attributions WHERE object_id = ?').run(id).changes, 1); };
  // Révélés après la reprise des anciens tableaux : seule leur création porte encore la marque.
  await f.restart(forget);
  let author = await f.connect(f.author);
  await author.update(ids[0], { stroke: '#101010' });
  assert.equal((await f.read(ids[0])).texts.includes(hiddenName), false);
  assert.equal((await f.read(ids[0])).card, 'anonymous');
  await author.write({ kind: 'delete', objectId: ids[0] });
  await author.write({ kind: 'create', object: strokes[0] });
  await author.update(ids[0], { stroke: '#202020' });
  assert.equal((await f.read(ids[0])).card, 'anonymous');
  // Révélés, retirés et rétablis avant elle : la reprise relit le journal.
  await author.write({ kind: 'delete', objectId: ids[1] });
  await author.write({ kind: 'create', object: strokes[1] });
  await f.restart(db => { forget(db); db.prepare("DELETE FROM board_note_attribution_migrations WHERE name = 'anonymous-object-attribution-v1'").run(); });
  author = await f.connect(f.author);
  await author.update(ids[1], { stroke: '#303030' });
  assert.equal((await f.read(ids[1])).card, 'anonymous');
  assert.equal((await f.read(ids[1])).texts.includes(hiddenName), false);
});

test('texts, shapes and restored objects revealed by the previous server stay anonymous in every reading', async t => {
  const f = await fixture(t);
  const drafts = [{ type: 'text', text: 'Secret écrit', w: 160, h: 60 }, { type: 'rect', text: 'Secret posé', w: 160, h: 90 }, { type: 'arrow', w: 143, h: 0, points: [{ x: 0, y: 0 }, { x: 143, y: 0 }] }];
  const { round: { id: roundId } } = await f.ok(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  for (const [index, { text = '', ...object }] of drafts.entries()) {
    await f.ok(f.author, `${f.path}/private-workshop`, 'POST', { action: 'save-note', roundId, noteId: `n${index}`, text, x: 100, y: 900 + 200 * index, object });
  }
  await f.ok(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'close', roundId });
  const revealed = (await f.ok(f.owner, f.path)).objects.filter(({ y }) => y >= 800);
  assert.deepEqual(revealed.map(({ type }) => type).sort(), ['arrow', 'rect', 'text']);
  // Rien ne garde leurs identifiants, et la reprise du démarrage est déjà passée.
  const forget = db => { for (const { id } of revealed) db.prepare('DELETE FROM board_anonymous_note_attributions WHERE object_id = ?').run(id); };
  await f.restart(forget);
  const anonymous = async () => {
    await f.badges(revealed.map(({ id }) => id));
    const queries = ['', '?badges=1', '?badges=all', '?objects=1', '?objects=all'];
    const { revision } = await f.ok(f.owner, f.path);
    for (const { id, type } of revealed) queries.push(`/${id}?observedRevision=${revision}&objects=${type === 'arrow' ? 'all' : 1}`);
    for (const query of queries) assert.equal(JSON.stringify(await f.ok(f.viewer, `${f.path}/note-last-editors${query}`)).includes(hiddenName), false, query);
    for (const { id } of revealed) assert.equal((await f.read(id)).filter, 'anonymous');
  };
  let author = await f.connect(f.author);
  for (const { id } of revealed) await author.update(id, { stroke: '#101010', opacity: 0.9 });
  await anonymous();
  for (const object of revealed) {
    await author.write({ kind: 'delete', objectId: object.id });
    await author.write({ kind: 'create', object });
  }
  await f.restart(forget);
  author = await f.connect(f.author);
  for (const { id } of revealed) await author.update(id, { stroke: '#202020', opacity: 0.8 });
  await anonymous();

  // Le même identifiant sur un autre tableau ne porte pas ce secret.
  const text = revealed.find(({ type }) => type === 'text');
  const { board: other } = await f.ok(f.author, '/api/boards/import', 'POST', { name: 'Voisin', objects: [{ id: 'ailleurs', type: 'text', text: 'Libre', x: 0, y: 0, w: 160, h: 60 }] });
  const db = new DatabaseSync(f.database);
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    db.prepare('UPDATE board_objects SET id = ? WHERE board_id = ?').run(text.id, other.id);
  } finally { db.close(); }
  assert.deepEqual((await f.ok(f.author, `/api/boards/${other.id}/note-last-editors?objects=all`)).editors, []);

  // Converti en post-it, il le reste ; ses réactions taisent aussi leurs noms, dont l’absence désignerait l’auteur.
  await f.badges([text.id], false);
  await f.restart(forget);
  const { objects, revision, draftScope } = await f.ok(f.owner, f.path);
  await f.ok(f.owner, `${f.path}/object-conversion/${text.id}`, 'POST', { requestId: randomUUID(), draftScope, observedRevision: revision,
    currentObject: objects.find(({ id }) => id === text.id), currentFormat: null, target: 'sticky' });
  await (await f.connect(f.author)).update(text.id, { text: 'Secret converti' });
  assert.equal(JSON.stringify(await f.ok(f.viewer, `${f.path}/note-last-editors`)).includes(hiddenName), false);
  const reactions = `${f.path}/sticky-reactions/${text.id}`;
  const latest = await f.ok(f.owner, f.path);
  await f.ok(f.owner, reactions, 'PATCH', { observedRevision: latest.revision, kind: 'love' });
  const read = await f.ok(f.viewer, `${reactions}?revision=${latest.revision}&names=1`);
  assert.equal(read.namesHidden, true);
  assert.deepEqual(read.reactions.map(({ count, names }) => [count, names]), [[1, []]]);
});

test('a planner measured again keeps the editor of its columns, and a synchronised card has none', async t => {
  const f = await fixture(t);
  const [owner, author] = [await f.connect(f.owner), await f.connect(f.author)];
  await author.update(f.ids.zone, edits.zone);
  const { objectEditorChanged } = await import('../../server/note-last-editor.mjs');
  const column = { type: 'frame', text: 'Mardi', points: [{ x: 1, y: 200 }] };
  assert.equal(objectEditorChanged(column, { ...column, h: 400, points: [{ x: 1, y: 400 }] }), false);
  assert.equal(objectEditorChanged(column, { ...column, text: 'Mercredi' }), true);
  assert.equal(objectEditorChanged({ type: 'table', points: [{ x: 1, y: 2 }] }, { type: 'table', points: [{ x: 1, y: 3 }] }), true);

  const mirror = { id: randomUUID(), type: 'card', x: 0, y: 400, w: 160, h: 120, cardMirrorOf: f.ids.carte };
  await owner.write({ kind: 'create', object: mirror });
  assert.equal((await f.badges([mirror.id])).status, 409);
  const { revision } = await f.ok(f.owner, f.path);
  assert.equal((await f.send(f.viewer, `${f.path}/note-last-editors/${mirror.id}?observedRevision=${revision}&objects=all`)).status, 409);
});

test('a change made by the previous server leaves the author unknown', async t => {
  const f = await fixture(t);
  await (await f.connect(f.author)).update(f.ids.fleche, edits.fleche);
  await f.badges([f.ids.fleche]);
  assert.equal((await f.read(f.ids.fleche)).badge, hiddenName);
  await f.restart(db => db.prepare("UPDATE board_objects SET payload = json_set(payload, '$.linePattern', 'dotted') WHERE id = ?").run(f.ids.fleche));
  const { texts, ...names } = await f.read(f.ids.fleche);
  assert.deepEqual(names, { filter: 'unknown', badge: 'unknown', card: 'unknown' });
  assert.equal(texts.includes(hiddenName), false);
});

test('a suspended account, still a member, loses its name', async t => {
  const f = await fixture(t, { administered: true });
  await (await f.connect(f.author)).update(f.ids.dessin, edits.dessin);
  await f.badges([f.ids.dessin]);
  manageAdministrators(f.database, { email: f.owner.email });
  await f.ok(f.owner, `/api/application/accounts/${f.author.id}/suspension`, 'PUT', { suspended: true });
  const { texts, ...names } = await f.read(f.ids.dessin);
  assert.deepEqual(names, { filter: 'unknown', badge: 'unknown', card: 'unknown' });
  assert.equal(texts.includes(hiddenName) || texts.includes(f.author.id), false);
});

test('a removed member loses their name', async t => {
  const f = await fixture(t);
  await (await f.connect(f.author)).update(f.ids.dessin, edits.dessin);
  await f.badges([f.ids.dessin]);
  assert.equal((await f.read(f.ids.dessin)).badge, hiddenName);
  await f.ok(f.owner, `${f.path}/share?email=${encodeURIComponent(f.author.email)}`, 'DELETE');
  const { texts, ...names } = await f.read(f.ids.dessin);
  assert.deepEqual(names, { filter: 'unknown', badge: 'unknown', card: 'unknown' });
  assert.equal(texts.includes(hiddenName) || texts.includes(f.author.id), false);
  assert.equal((await f.send(f.author, `${f.path}/note-last-editors?objects=all`)).status, 404);
});

test('visitors: their contribution shows only a number, and a visit reads no author at all', async t => {
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 400, text: 'Idées' };
  const f = await visitorWorkshop(t, [zone]);
  await accepted(f.guest.edit([await f.update(zone, { text: 'Idées revues' })]));
  const endpoint = `/api/boards/${f.boardId}/note-last-editors`;
  const { revision, draftScope } = await f.scene();
  assert.equal((await f.server.call(endpoint, { ...f.owner, method: 'PUT', body: { ids: [zone.id], show: true, observedRevision: revision, draftScope } })).status, 200);
  const { editors: [editor, ...others] } = await accepted(f.server.call(`${endpoint}?badges=all`, f.owner));
  assert.deepEqual(others, []);
  assert.deepEqual([editor.kind, /^Visiteur [\dA-F]{8}$/u.test(editor.name)], ['visitor', true]);

  // Un membre signe ensuite l’objet : la page des visiteurs, contribution ou lecture seule, n’en sait rien.
  const member = await f.server.member(f.owner, f.boardId);
  await member.write(zone.id, { text: 'Idées signées' });
  assert.equal((await accepted(f.server.call(`${endpoint}?badges=all`, f.owner))).editors[0].name, 'Membre de recette');
  for (const query of ['?objects=all', '?badges=all', `/${zone.id}?observedRevision=${revision}&objects=all`]) {
    assert.equal((await f.server.call(endpoint + query, { cookie: f.guest.cookie })).status, 401);
  }
  const pages = [await f.guest.read()];
  // Le lien de lecture remplace celui des contributions.
  await accepted(f.server.call(`/api/boards/${f.boardId}/visitor-link/${f.link.id}`, { ...f.owner, method: 'DELETE' }));
  const reading = await f.server.guest(await f.server.link(f.owner, f.boardId, null), { contributes: false });
  pages.push(await reading.read());
  for (const page of pages) {
    assert.match(JSON.stringify(page), /Idées signées/u);
    assert.doesNotMatch(JSON.stringify(page), /Membre de recette|lastEditor|editorName|"badge"/u);
  }
});

test('scenes, copies and archives carry neither the author nor the setting', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.author);
  for (const name of ['zone', 'trait', 'tableau']) await author.update(f.ids[name], edits[name]);
  await f.badges(Object.values(f.ids));
  const source = await f.ok(f.owner, f.path);
  const { board } = await f.ok(f.owner, `${f.path}/duplicate`, 'POST', {});
  const copy = `/api/boards/${board.id}`;
  assert.deepEqual((await f.ok(f.owner, `${copy}/note-last-editors?objects=all`)).editors, []);
  assert.deepEqual((await f.ok(f.owner, `${copy}/note-last-editors?badges=all`)).editors, []);
  for (const text of [JSON.stringify(source.objects), JSON.stringify((await f.ok(f.owner, copy)).objects), JSON.stringify(await f.ok(f.owner, `${f.path}/preview`))]) {
    assert.equal(text.includes(hiddenName) || text.includes(f.author.id), false);
  }
  // Un tableau recréé depuis ces objets, comme une archive rouverte, repart sans auteur.
  const { board: { id } } = await f.ok(f.viewer, '/api/boards/import', 'POST', { name: 'Archive', objects: source.objects });
  assert.deepEqual((await f.ok(f.viewer, `/api/boards/${id}/note-last-editors?objects=all`)).editors, []);
});
