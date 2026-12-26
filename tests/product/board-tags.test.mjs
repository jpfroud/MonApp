import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { boardTagColors, boardTagLimit, boardTagList, boardTagsChange, carriedTagColors, changeBoardTags } from '../../server/board-tag-rules.mjs';
import { stickyTagLimit } from '../../server/sticky-tags.mjs';
import { visitorNoteOperation } from '../../server/visitor-note-operations.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const previous = process.env.CANEVIF_BOARD_TAGS_PREVIOUS;
const red = '#e5484d';
const blue = '#3b82f6';
const note = (text, fields = {}) => ({ id: randomUUID(), type: 'sticky', text, x: 0, y: 0, w: 160, h: 120, ...fields });
const never = () => false;

async function historicalFactory(modulePath) {
  const { createCanevifServer } = await import(pathToFileURL(modulePath).href);
  return async (dbPath, options) => {
    const app = createCanevifServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  };
}

async function fixture(t, objects, { factory = startServer } = {}) {
  const database = await temporaryDatabase();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  let app = await factory(database.path, options);
  const clients = new Set();
  async function stop() {
    await Promise.all([...clients].map(client => client.close()));
    clients.clear();
    const stopped = app;
    app = undefined;
    await stopped?.close();
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader] = await Promise.all(['Lou Origine', 'Ari Édition', 'Noa Lecture'].map(name => account(app.url, name)));
  const call = (path, method = 'GET', body, actor = owner) => request(app.url, path,
    { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
  const imported = await call('/api/boards/import', 'POST', { name: 'Étiquettes en couleur', objects });
  assert.equal(imported.status, 201, imported.data?.message);
  const boardId = imported.data.board.id;
  const path = '/api/boards/' + boardId;
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(path + '/share', 'POST', { email: member.email, role })).status, 200);
  }

  async function open(actor = owner) {
    const live = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id]]);
    clients.add(live);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    const messages = [];
    live.socket.on('message', raw => messages.push(JSON.parse(raw.toString())));
    /** Envoie une commande et attend sa réponse, jamais une réponse gardée d’un envoi précédent. */
    function answer(command, answers) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { live.socket.off('message', receive); reject(new Error('No answer from the board')); }, 4000);
        function receive(raw) {
          const message = JSON.parse(raw.toString());
          const found = (message.type === 'ops' ? message.operations.map(entry => ({ type: 'op', ...entry })) : [message]).find(answers);
          if (!found) return;
          clearTimeout(timer);
          live.socket.off('message', receive);
          resolve(found);
        }
        live.socket.on('message', receive);
        live.send(command);
      });
    }
    return { live, snapshot, messages,
      write: (op, scope = snapshot.draftScope) => answer({ type: 'op', draftScope: scope, op }, message => message.op?.id === op.id || message.opId === op.id),
      batch(operations, id = randomUUID()) {
        const last = operations.at(-1).id;
        return answer({ type: 'op-batch', id, draftScope: snapshot.draftScope, operations },
          message => message.op?.id === last || message.opId === last || message.type === 'batch-error' && message.id === id);
      } };
  }
  return { owner, editor, reader, boardId, path, call, open,
    scene: async (id = boardId) => (await call('/api/boards/' + id)).data,
    query(run) {
      const db = new DatabaseSync(database.path);
      try { return run(db); } finally { db.close(); }
    },
    async restart(next = startServer) {
      await stop();
      app = await next(database.path, options);
    } };
}

const retag = (object, tags, boardTags, extra = {}) => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch: { tags },
  expectedTags: object.tags ?? [], ...(boardTags && { boardTags }), ...extra });

function retagAll(scene, changes, boardTags) {
  return changes.map(([object, tags], index) => retag(object, tags, index ? undefined : boardTags, {
    expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null, stickyTags: { observedRevision: scene.revision } },
  }));
}

const tagsOf = scene => Object.fromEntries(scene.objects.map(object => [object.text, object.tags ?? []]));

test('a tag change applies only to the state its author saw', () => {
  const urgent = { label: 'Urgent', color: red };
  const team = { label: 'Équipe' };
  const change = (tags, expected, next, inUse = never) => changeBoardTags(tags, { expected, next }, inUse);
  assert.deepEqual(change([], [], [urgent]), { tags: [urgent] });
  assert.deepEqual(change([urgent], [], [{ label: 'URGENT', color: blue }]), { tags: [urgent] }, 'someone created it first: their colour stays');
  assert.deepEqual(change([urgent], [urgent], [{ label: 'Urgent', color: blue }]), { tags: [{ label: 'Urgent', color: blue }] });
  assert.deepEqual(change([urgent], [urgent], [{ label: 'urgent' }]), { tags: [{ label: 'urgent' }] }, 'a new spelling is a change');
  assert.deepEqual(change([urgent], [{ label: 'Urgent', color: blue }], [{ label: 'Urgent' }]), { conflict: true });
  assert.deepEqual(change([], [urgent], [{ label: 'Urgent', color: blue }]), { conflict: true }, 'the coloured tag is gone');
  assert.deepEqual(change([], [team], [{ ...team, color: blue }]), { tags: [{ ...team, color: blue }] }, 'an older tag has no entry yet');
  assert.deepEqual(change([urgent, team], [urgent], []), { tags: [team] });
  const recoloured = { label: 'Urgent', color: blue };
  assert.deepEqual(change([recoloured], [urgent], [{ label: 'Priorité', color: red }]), { conflict: true }, 'renaming must not erase a colour nobody saw');
  assert.deepEqual(change([], [urgent], [{ label: 'Priorité', color: red }]), { conflict: true }, 'someone else renamed or deleted it');
  assert.deepEqual(change([recoloured, team], [urgent, team], [team]), { conflict: true }, 'nor does merging');
  const others = [recoloured, team];
  assert.equal(change(others, [urgent], []).tags, others, 'undoing a creation leaves the colour someone else chose');
  const kept = [urgent, team];
  assert.equal(change(kept, [urgent], [], key => key === 'urgent').tags, kept, 'a tag still on a note stays');
  assert.equal(change(kept, [urgent], [urgent]).tags, kept);

  const merged = change([urgent, team], [urgent, team], [team]);
  assert.deepEqual(merged, { tags: [team] });
  assert.deepEqual(change(merged.tags, [team], [urgent, team]).tags.toSorted((a, b) => a.label < b.label ? -1 : 1), [urgent, team], 'undoing a merge restores both');

  const full = Array.from({ length: boardTagLimit }, (_, index) => ({ label: `Étiquette ${index}` }));
  assert.deepEqual(change(full, [], [urgent]), { limit: true });
  assert.equal(change(full, [full[0]], [urgent]).tags.length, boardTagLimit, 'renaming works on a full board');
  assert.deepEqual(change(full, [full[0]], [urgent], () => true), { limit: true });
});

test('only well-formed tags enter the board list', () => {
  assert.deepEqual(boardTagList([{ label: '  Urgent ', color: '#E5484D' }, { label: '🚀' }]), [{ label: 'Urgent', color: red }, { label: '🚀' }]);
  for (const tags of [null, {}, [null], ['Urgent'], [{}], [{ label: '' }], [{ label: 'a'.repeat(33) }], [{ label: 'a\nb' }], [{ label: 'A', color: 'red' }],
    [{ label: 'A', color: '#fff' }], [{ label: 'A', color: null }], [{ label: 'A', id: 1 }], [{ label: 'A' }, { label: 'a' }],
    Array.from({ length: boardTagLimit + 1 }, (_, index) => ({ label: `${index}` }))]) assert.equal(boardTagList(tags), null, JSON.stringify(tags)?.slice(0, 60));
  const tag = { label: 'A' };
  assert.deepEqual(boardTagsChange({ expected: [], next: [tag] }), { expected: [], next: [tag] });
  for (const change of [null, [], {}, { expected: [], next: [] }, { expected: [tag] }, { expected: [tag], next: [], extra: 1 },
    { expected: [], next: Array.from({ length: 5 }, (_, index) => ({ label: `${index}` })) }]) assert.equal(boardTagsChange(change), null);
  const colors = [{ label: 'Urgent', color: red }, { label: 'Secret', color: blue }, { label: 'Équipe' }];
  assert.deepEqual([...boardTagColors(colors)], [['urgent', red], ['secret', blue]]);
  assert.deepEqual(carriedTagColors(colors, [{ tags: ['URGENT', 'Équipe'] }, {}]), [colors[0]]);
  assert.deepEqual(carriedTagColors(colors, [{ tags: ['Équipe'] }]), []);
});

test('a coloured tag reaches every member with its note, survives a restart and is written once', async t => {
  const a = note('A', { tags: ['Ancienne'] });
  const f = await fixture(t, [a]);
  const [author, viewer] = [await f.open(f.editor), await f.open(f.reader)];
  assert.deepEqual(author.snapshot.boardTags, { version: 0, tags: [] });
  assert.deepEqual(viewer.snapshot.boardTags, { version: 0, tags: [] });
  assert.equal(f.query(db => db.prepare("SELECT count(*) AS total FROM board_objects WHERE id = ':tags'").get().total), 0, 'an ordinary board stores nothing');
  const before = await f.scene();

  const created = retag(a, ['Ancienne', 'Urgent'], { expected: [], next: [{ label: 'Urgent', color: red }] });
  const seen = viewer.live.next(message => message.op?.id === created.id);
  const committed = await author.write(created);
  assert.deepEqual(committed, { type: 'op', op: { id: created.id, kind: 'update', objectId: a.id, patch: created.patch },
    revision: before.revision + 1, userId: f.editor.id });
  assert.deepEqual(await seen, committed);
  const registry = { version: 1, tags: [{ label: 'Urgent', color: red }] };
  for (const { messages } of [author, viewer]) {
    const kinds = messages.filter(({ type }) => type === 'board-tags' || type === 'op' || type === 'ops');
    assert.deepEqual(kinds[0], { type: 'board-tags', ...registry }, 'the colour is known before the note that shows it');
    assert.equal(kinds.length, 2);
  }
  assert.deepEqual((await f.scene()).boardTags, registry);

  assert.deepEqual(await author.write(created), { type: 'ack', opId: created.id, revision: committed.revision });
  assert.equal((await author.write({ ...created, patch: { tags: ['Autre'] } })).code, 'operation_id_conflict');
  assert.deepEqual((await f.scene()).boardTags, registry);
  await f.restart();
  const reopened = await f.open(f.editor);
  assert.deepEqual(reopened.snapshot.boardTags, registry);
  assert.equal((await reopened.write(created)).type, 'ack');
  const after = await f.scene();
  assert.deepEqual(after.boardTags, registry);
  assert.deepEqual(after.objects, [{ ...a, tags: ['Ancienne', 'Urgent'] }], 'the registry is not an object of the board');
  assert.equal(after.revision, before.revision + 1);
});

test('two people recolour the same tag: the second one is told and nothing is lost', async t => {
  const a = note('A', { tags: ['Urgent'] });
  const f = await fixture(t, [a]);
  const [first, second] = [await f.open(), await f.open(f.editor)];
  const recolour = (from, to) => retag(a, ['Urgent'], { expected: [{ label: 'Urgent', ...(from && { color: from }) }], next: [{ label: 'Urgent', color: to }] });
  const thumbnailColors = async () => (await f.call(f.path + '/preview')).data.tagColors;
  assert.equal(await thumbnailColors(), undefined);
  assert.equal((await first.write(recolour(undefined, red))).type, 'op');
  assert.deepEqual(await thumbnailColors(), [{ label: 'Urgent', color: red }]);
  const { revision } = await f.scene();
  const late = recolour(undefined, blue);
  assert.equal((await second.write(late)).code, 'board_tags_changed');
  assert.equal((await second.write(late)).code, 'board_tags_changed', 'a repeated refusal stays a refusal');
  const kept = await f.scene();
  assert.deepEqual(kept.boardTags, { version: 1, tags: [{ label: 'Urgent', color: red }] });
  assert.equal(kept.revision, revision);

  const mixed = retag(a, ['Urgent', 'Équipe'], { expected: [{ label: 'Urgent' }], next: [{ label: 'Urgent', color: blue }] });
  assert.equal((await second.write(mixed)).code, 'board_tags_changed');
  assert.deepEqual(tagsOf(await f.scene()), { A: ['Urgent'] }, 'a refused colour also leaves the note as it was');
  assert.equal((await second.write(recolour(red, blue))).type, 'op');
  assert.deepEqual(await thumbnailColors(), [{ label: 'Urgent', color: blue }], 'the home page never keeps an old colour');
  assert.equal((await second.write(recolour(blue, red))).type, 'op', 'undoing gives the first colour back');
  assert.deepEqual((await f.scene()).boardTags, { version: 3, tags: [{ label: 'Urgent', color: red }] });
});

test('nobody loses a colour chosen by someone else when renaming, deleting or undoing', async t => {
  const objects = [note('A'), note('B', { x: 200 })];
  const f = await fixture(t, objects);
  const [first, second] = [await f.open(), await f.open(f.editor)];
  const [urgent, green] = [{ label: 'Urgent', color: red }, { label: 'Urgent', color: '#2f9e5b' }];
  const [creation, undo] = [retag(objects[0], ['Urgent'], { expected: [], next: [urgent] }), { expected: [urgent], next: [] }];
  assert.equal((await first.write(creation)).type, 'op');
  const [a, b] = (await f.scene()).objects;
  assert.equal((await second.write(retag(b, [], { expected: [urgent], next: [green] }))).type, 'op');
  const recoloured = await f.scene();

  const rename = retag(a, ['Priorité'], { expected: [urgent], next: [{ label: 'Priorité', color: red }] });
  assert.equal((await first.write(rename)).code, 'board_tags_changed');
  assert.deepEqual(await f.scene(), recoloured);
  assert.equal((await first.write(retag(a, [], undo))).type, 'op');
  const undone = await f.scene();
  assert.deepEqual(tagsOf(undone), { A: [], B: [] });
  assert.deepEqual(undone.boardTags.tags, [green], 'the undo takes back the label, not the other person’s colour');
  assert.equal((await first.write(retag(undone.objects[0], ['Urgent'], { expected: undo.next, next: undo.expected }))).type, 'op');
  assert.deepEqual((await f.scene()).boardTags.tags, [green], 'and the redo does not bring the old colour back');
});

test('renaming, merging and deleting a tag on several notes undo exactly', async t => {
  const objects = [note('A', { tags: ['Urgent', 'Équipe'] }), note('B', { x: 200, tags: ['urgent'] }), note('C', { x: 400, tags: ['Équipe'] })];
  const f = await fixture(t, objects);
  const author = await f.open();
  const urgent = { label: 'Urgent', color: red };
  const team = { label: 'Équipe', color: blue };
  assert.equal((await author.write(retag(objects[0], ['Urgent', 'Équipe'], { expected: [{ label: 'Urgent' }, { label: 'Équipe' }], next: [urgent, team] }))).type, 'op');
  const start = await f.scene();
  const sorted = scene => scene.boardTags.tags.toSorted((left, right) => left.label < right.label ? -1 : 1);

  async function round(changes, boardTags, expectedTags) {
    const before = await f.scene();
    const find = text => before.objects.find(object => object.text === text);
    assert.equal((await author.batch(retagAll(before, changes.map(([text, tags]) => [find(text), tags]), boardTags))).type, 'op');
    const applied = await f.scene();
    assert.deepEqual(sorted(applied), expectedTags);
    for (const [text, tags] of changes) assert.deepEqual(tagsOf(applied)[text], tags);
    const undo = retagAll(applied, changes.map(([text]) => [applied.objects.find(object => object.text === text), find(text).tags]),
      { expected: boardTags.next, next: boardTags.expected });
    assert.equal((await author.batch(undo)).type, 'op');
    const restored = await f.scene();
    assert.deepEqual(restored.objects, start.objects);
    assert.deepEqual(sorted(restored), sorted(start));
  }
  const late = { label: 'En retard', color: red };
  await round([['A', ['En retard', 'Équipe']], ['B', ['En retard']]], { expected: [urgent], next: [late] }, [late, team]);
  await round([['A', ['Équipe']], ['B', ['Équipe']]], { expected: [urgent, team], next: [team] }, [team]);
  await round([['A', ['Équipe']], ['B', []]], { expected: [urgent], next: [] }, [team]);

  const before = await f.scene();
  const partial = retagAll(before, [[before.objects[0], ['Équipe']], [before.objects[2], []]], { expected: [urgent], next: [] });
  assert.equal((await author.batch(partial)).type, 'op');
  assert.deepEqual(sorted(await f.scene()), [urgent, team], 'a note added meanwhile keeps its tag and its colour');
  assert.deepEqual(tagsOf(await f.scene()).B, ['urgent']);
});

test('a refused batch leaves the notes and the colours untouched', async t => {
  const objects = [note('A', { tags: ['Urgent'] }), note('B', { x: 200, tags: ['Urgent'] })];
  const f = await fixture(t, objects);
  const author = await f.open();
  const before = await f.scene();
  const late = { label: 'En retard', color: red };
  const rename = expected => retagAll(before, objects.map(object => [object, ['En retard']]), { expected: [expected], next: [late] });
  const id = randomUUID();
  const conflict = rename({ label: 'Urgent', color: red });
  assert.equal((await author.batch(conflict, id)).code, 'board_tags_changed');
  assert.equal((await author.batch(conflict, id)).code, 'board_tags_changed', 'a repeated refusal stays a refusal');
  assert.deepEqual(await f.scene(), before);

  const misplaced = retagAll(before, objects.map(object => [object, ['En retard']]));
  misplaced[1].boardTags = { expected: [], next: [{ label: 'En retard' }] };
  const twice = retagAll(before, objects.map(object => [object, ['En retard']]), { expected: [], next: [{ label: 'En retard' }] });
  twice[1].boardTags = twice[0].boardTags;
  for (const operations of [misplaced, twice]) assert.equal((await author.batch(operations)).code, 'invalid_request');
  assert.deepEqual(await f.scene(), before);
  assert.equal((await author.batch(rename({ label: 'Urgent' }))).type, 'op');
  assert.deepEqual((await f.scene()).boardTags, { version: 1, tags: [late] });
});

test('limits: two hundred tags on the board, twenty on a note', async t => {
  const names = Array.from({ length: boardTagLimit }, (_, index) => `Étiquette ${String(index).padStart(3, '0')}`);
  const a = note('A');
  const crowded = note('B', { x: 200, tags: names.slice(0, stickyTagLimit) });
  const f = await fixture(t, [a, crowded]);
  assert.equal(stickyTagLimit, 20);
  const author = await f.open();
  for (let index = 0; index < names.length; index += 4) {
    const next = names.slice(index, index + 4).map(label => ({ label }));
    const { boardTags: { version } } = await f.scene();
    assert.equal((await author.write(retag(a, [], { expected: [], next }))).type, 'op');
    assert.equal((await f.scene()).boardTags.version, version + 1);
  }
  const full = await f.scene();
  assert.equal(full.boardTags.tags.length, boardTagLimit);
  const extra = retag(a, ['Une de trop'], { expected: [], next: [{ label: 'Une de trop' }] });
  assert.equal((await author.write(extra)).code, 'board_tags_full');
  assert.equal((await author.write(extra)).code, 'board_tags_full');
  assert.deepEqual(await f.scene(), full);
  assert.equal((await author.write(retag(a, [], { expected: [{ label: names.at(-1) }], next: [{ label: 'Renommée', color: red }] }))).type, 'op');
  assert.equal((await f.scene()).boardTags.tags.length, boardTagLimit);
  assert.equal((await author.write(retag(crowded, [...crowded.tags, names[30]]))).code, 'invalid_request');
  assert.deepEqual(tagsOf(await f.scene()).B, crowded.tags);
});

test('a visitor labels a note without ever reaching the board tags', () => {
  const op = { id: randomUUID(), kind: 'update', stickyAppearanceField: 'tags', objectId: randomUUID(), expectedCreatedRevision: 1,
    expected: { tags: ['Urgent'] }, patch: { tags: ['Urgent', 'Client'] } };
  const read = input => visitorNoteOperation(input, ...Array(20).fill(true));
  assert.deepEqual(read(op).patch, op.patch);
  assert.throws(() => read({ ...op, boardTags: { expected: [], next: [{ label: 'Client', color: red }] } }), { code: 'invalid_request' });
});

test('only editors change the board tags, outside a private round and with a well-formed command', async t => {
  const a = note('A', { tags: ['Urgent'] });
  const b = note('B', { x: 200, tags: ['Urgent'] });
  const f = await fixture(t, [a, b]);
  const [author, viewer] = [await f.open(f.editor), await f.open(f.reader)];
  const before = await f.scene();
  const next = [{ label: 'Nouvelle', color: red }];
  const change = () => retag(a, ['Urgent', 'Nouvelle'], { expected: [], next });
  assert.equal((await viewer.write(change())).code, 'forbidden');
  const { expectedTags, ...unguarded } = change();
  for (const op of [unguarded, { ...change(), patch: { tags: ['Urgent'], x: 5 } }, { ...change(), patch: { x: 5 } }, { ...change(), boardTags: null },
    { ...change(), boardTags: { expected: [], next: [{ label: 'Nouvelle', color: 'rouge' }] } },
    { ...change(), boardTags: { expected: [], next, version: 3 } }]) assert.equal((await author.write(op)).code, 'invalid_request', JSON.stringify(op.boardTags));
  // Aucun identifiant accepté par l’application ne désigne la ligne du registre.
  assert.equal((await author.write({ id: randomUUID(), kind: 'create', object: { ...note('Intrus'), id: ':tags' } })).code, 'invalid_request');
  assert.equal((await author.write({ id: randomUUID(), kind: 'delete', objectId: ':tags' })).code, 'invalid_request');
  assert.deepEqual(await f.scene(), before);

  const round = await f.call(f.path + '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  const hidden = change();
  assert.equal((await author.write(hidden)).code, 'board_tags_private_workshop');
  const everywhere = retagAll(before, [[a, ['Pressé']], [b, ['Pressé']]], { expected: [{ label: 'Urgent' }], next: [{ label: 'Pressé', color: red }] });
  assert.equal((await author.batch(everywhere)).code, 'sticky_appearance_private_workshop', 'grouped note settings already wait for the end');
  assert.deepEqual(tagsOf(await f.scene()), { A: ['Urgent'], B: ['Urgent'] }, 'a refused rename leaves every note alone');
  assert.equal((await author.write(retag(a, ['Urgent', 'Nouvelle']))).type, 'op', 'a plain label still works, as before');
  assert.equal((await f.call(f.path + '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.equal((await author.write(hidden)).code, 'board_tags_private_workshop', 'the refusal is remembered with its operation');
  assert.deepEqual((await f.scene()).boardTags, { version: 0, tags: [] });
});

test('copies, versions and archives keep the colours', async t => {
  const a = note('A', { tags: ['Urgent'] });
  const f = await fixture(t, [a]);
  const author = await f.open();
  assert.equal((await author.write(retag(a, ['Urgent'], { expected: [{ label: 'Urgent' }], next: [{ label: 'Urgent', color: red }] }))).type, 'op');
  assert.equal((await author.write(retag(a, ['Urgent'], { expected: [], next: [{ label: 'Sans note', color: blue }] }))).type, 'op');
  const tags = [{ label: 'Urgent', color: red }, { label: 'Sans note', color: blue }];
  const copied = async id => (await f.scene(id)).boardTags;

  const duplicate = await f.call(f.path + '/duplicate', 'POST', {});
  assert.equal(duplicate.status, 201);
  assert.deepEqual(await copied(duplicate.data.board.id), { version: 1, tags });
  const version = await f.call(f.path + '/versions', 'POST', { name: 'Avant' });
  assert.equal(version.status, 201);
  const restored = await f.call(`${f.path}/versions/${version.data.version.id}`, 'POST', {});
  assert.equal(restored.status, 201);
  assert.deepEqual(await copied(restored.data.board.id), { version: 1, tags });

  const archive = await f.call(f.path + '/native-archive');
  assert.equal(archive.status, 200);
  assert.deepEqual(archive.data.stickyTags, tags);
  const imported = await f.call('/api/boards/import', 'POST', { name: 'Archive', objects: archive.data.objects, stickyTags: archive.data.stickyTags });
  assert.equal(imported.status, 201);
  assert.deepEqual(await copied(imported.data.board.id), { version: 1, tags });
  const enriched = await f.call('/api/boards/import', 'POST', { format: 'canevif-board', version: 2, name: 'Archive enrichie',
    scene: { objects: archive.data.objects, textFormats: [], stickyTags: tags } });
  assert.equal(enriched.status, 201, enriched.data.message);
  assert.deepEqual(await copied(enriched.data.board.id), { version: 1, tags });
  const damaged = await f.call('/api/boards/import', 'POST', { name: 'Abîmée', objects: [], stickyTags: [{ label: 'A', color: 'rouge' }] });
  assert.equal(damaged.data.code, 'invalid_request');
  const plain = await f.call('/api/boards/import', 'POST', { name: 'Sans couleur', objects: [a] });
  assert.deepEqual(await copied(plain.data.board.id), { version: 0, tags: [] });
  assert.equal((await f.call(`/api/boards/${plain.data.board.id}/native-archive`)).data.stickyTags, undefined, 'an ordinary archive does not change');
});

test('the previous version keeps the colours it does not know', {
  timeout: 30_000, skip: previous ? false : 'Set CANEVIF_BOARD_TAGS_PREVIOUS to the exact historical server/index.mjs',
}, async t => {
  const predecessor = await historicalFactory(previous);
  const a = note('A', { tags: ['Urgent'] });
  const b = note('B', { x: 200, tags: ['Urgent'] });
  const f = await fixture(t, [a, b], { factory: predecessor });
  assert.equal((await f.open()).snapshot.boardTags, undefined);
  await f.restart();
  const author = await f.open();
  assert.deepEqual(author.snapshot.boardTags, { version: 0, tags: [] });
  // Un onglet resté dans la version précédente relit les brouillons du nouveau : il y ignore la couleur.
  const { operationInput } = await import(new URL('validation.mjs', pathToFileURL(previous)));
  const draft = retag(a, ['Urgent', 'Client'], { expected: [], next: [{ label: 'Client', color: red }] });
  const { boardTags: ignored, ...readable } = draft;
  assert.deepEqual(operationInput(draft), operationInput(readable));
  const coloured = retag(a, ['Urgent'], { expected: [{ label: 'Urgent' }], next: [{ label: 'Urgent', color: red }] });
  assert.equal((await author.write(coloured)).type, 'op');
  const before = await f.scene();
  const renamed = retagAll(before, before.objects.map(object => [object, ['Pressé']]),
    { expected: [{ label: 'Urgent', color: red }], next: [{ label: 'Pressé', color: red }] });
  const [renameId, restoreId] = [randomUUID(), randomUUID()];
  assert.equal((await author.batch(renamed, renameId)).type, 'op');
  const during = await f.scene();
  const restore = retagAll(during, before.objects.map((object, index) => [during.objects[index], object.tags]),
    { expected: [{ label: 'Pressé', color: red }], next: [{ label: 'Urgent', color: red }] });
  assert.equal((await author.batch(restore, restoreId)).type, 'op');
  assert.deepEqual((await f.scene()).objects, before.objects);
  const many = Array.from({ length: stickyTagLimit }, (_, index) => `Étiquette ${index}`);
  assert.equal((await author.write(retag(b, many))).type, 'op');
  const latest = await f.scene();

  await f.restart(predecessor);
  const sameAuthor = await f.open();
  assert.deepEqual(sameAuthor.snapshot.objects, latest.objects);
  assert.equal((await sameAuthor.write(coloured)).type, 'ack', 'an operation already saved is recognised, not refused');
  assert.equal((await sameAuthor.batch(renamed, renameId)).type, 'ack');
  const older = await f.open(f.editor);
  assert.equal(older.snapshot.boardTags, undefined);
  assert.equal((await older.write(retag(a, ['Urgent', 'Ancien serveur'], { expected: [], next: [{ label: 'Ignorée', color: blue }] }))).type, 'op',
    'the older server applies the label and ignores the colour');
  assert.equal((await older.write(retag({ ...a, tags: ['Urgent', 'Ancien serveur'] }, ['Ancien serveur', 'Équipe']))).type, 'op');
  assert.equal((await older.write({ id: randomUUID(), kind: 'update', objectId: b.id, patch: { x: 240 } })).type, 'op', 'a crowded note still moves');
  assert.equal((await older.write(retag({ ...b, tags: many }, many.slice(1)))).code, 'invalid_request', 'but its labels wait for the newer version');
  const archive = { name: 'Archive en couleur', objects: [a] };
  const stickyTags = [{ label: 'Urgent', color: red }];
  assert.equal((await f.call('/api/boards/import', 'POST', { format: 'canevif-board', version: 2, name: archive.name,
    scene: { objects: archive.objects, textFormats: [], stickyTags } })).status, 400, 'a coloured archive is refused rather than quietly stripped');
  assert.equal((await f.call('/api/boards/import', 'POST', archive)).status, 201);
  const copy = await f.call(f.path + '/duplicate', 'POST', {});
  assert.equal(copy.status, 201);
  assert.equal((await f.call(f.path + '/versions', 'POST', { name: 'Vue par l’ancienne version' })).status, 201);
  assert.equal((await f.call(f.path + '/native-archive')).status, 200);
  const edited = (await f.call(f.path)).data;

  await f.restart();
  const back = await f.open();
  assert.deepEqual(back.snapshot.boardTags, { version: 3, tags: [{ label: 'Urgent', color: red }] });
  assert.deepEqual(back.snapshot.objects, edited.objects);
  assert.deepEqual((await f.scene(copy.data.board.id)).boardTags, { version: 0, tags: [] }, 'a copy made by the older version has no colour');
  assert.equal((await back.write(coloured)).type, 'ack');
});
