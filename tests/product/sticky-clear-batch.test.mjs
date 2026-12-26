import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const features = ['richText', 'richTextLists', 'richTextLinks', 'stickyClearBatches'];
const empty = { text: '', tags: [], linkUrl: null };
const note = { id: 'a', type: 'sticky', text: 'Préparer', tags: ['Travail'], linkUrl: 'https://example.test/fiche',
  x: 10, y: 20, w: 100, h: 110, fill: '#adcaee', fontSize: 24, stickySketch: [[[50, 180], [620, 480]]] };
const format = { version: 1, label: { basis: note.text, runs: [{ start: 0, end: 4, bold: true, link: note.linkUrl }],
  list: [{ start: 0, kind: 'bullet', depth: 1 }] } };
const second = { id: 'b', type: 'sticky', x: 180, y: 20, w: 100, h: 110, tags: ['Simple'] };
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, reader] = await Promise.all(['Lou', 'Jo'].map(name => account(app.url, name)));
  const call = (path, method, body) => request(app.url, path,
    { method, body, cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id } });
  const imported = await call('/api/boards/import', 'POST', { name: 'Réutiliser les post-it', objects });
  assert.equal(imported.status, 201, imported.data?.message);
  const { id } = imported.data.board;
  const path = '/api/boards/' + id;
  assert.equal((await call(path + '/share', 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  async function open(user = owner, capabilities = features) {
    const client = connectBoard(app.url, id, user.cookie, [['account', user.id], ...capabilities.map(name => [name, '1'])]);
    await client.open;
    const snapshot = await client.next(message => message.type === 'snapshot');
    return { client, snapshot, draftScope: snapshot.draftScope };
  }
  return { database, reader, id, open, importBoard: objects => call('/api/boards/import', 'POST', { name: 'Source', objects }),
    call: (suffix, method, body) => call(path + suffix, method, body),
    scene: async () => (await call(path)).data,
    async restart() { await app.close(); app = await startServer(database.path); } };
}

function batch({ draftScope, snapshot }, objects, observedRevision = snapshot.revision, direction = 'clear') {
  const items = objects.map(({ id: objectId, text = '', tags = [], linkUrl = null, textFormat = null }) =>
    ({ objectId, text, tags, linkUrl, textFormat }));
  return { type: 'op-batch-sticky-clear', id: randomUUID(), draftScope, stickyClear: { direction, observedRevision, items },
    operations: items.map(({ objectId, text, tags, linkUrl }) => update(objectId, direction === 'clear' ? { ...empty } : { text, tags, linkUrl })) };
}

async function refused({ client }, command, code = 'invalid_request') {
  client.send(command);
  const failure = await client.next(message => message.type === 'batch-error' && message.id === command.id);
  assert.equal(failure.code, code, failure.message);
}

async function applied({ client }, command) {
  client.send(command);
  const events = [];
  for (const op of command.operations) {
    const event = await client.next(message => message.op?.id === op.id || message.type === 'batch-error' && message.id === command.id);
    assert.deepEqual(event.op, op, event.message);
    events.push(event);
  }
  return events;
}

async function change({ client, draftScope }, op, type = 'op') {
  client.send({ type, draftScope, op });
  const result = await client.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(result.type, 'op', result.message);
  return result.revision;
}

test('clear and restore atomically update labels, tags, links and rich text for old and current clients, including exact replay', async t => {
  const f = await fixture(t, [note, second]);
  const author = await f.open();
  assert.equal(author.snapshot.stickyClearBatches, true);
  const revision = await change(author, { ...update(note.id, {}), expectedText: note.text, observedRevision: author.snapshot.revision,
    expectedTextFormat: null, textFormat: format }, 'op-rich-text');
  const reactions = '/sticky-reactions/' + note.id;
  const { data: { createdRevision } } = await f.call(reactions + '?revision=' + revision);
  assert.equal((await f.call(reactions, 'PUT', { kind: 'approve', createdRevision, present: true })).status, 200);
  const added = await f.call('/comments', 'POST', { text: 'À conserver', objectId: note.id });
  assert.equal(added.status, 201);
  const [peer, basic, legacy] = await Promise.all([f.open(f.reader), f.open(f.reader, ['richText']), f.open(f.reader, [])]);
  assert.equal(legacy.snapshot.stickyClearBatches, undefined);
  const originals = [{ ...note, textFormat: format }, second];
  const clear = batch(author, originals, revision);
  const cleared = await applied(author, clear);
  assert.deepEqual(cleared.map(entry => entry.textFormat), [null, null]);
  for (const [reader, expected] of [[peer, null], [basic, null], [legacy, undefined]]) {
    const received = await reader.client.next(event => event.op?.id === clear.operations[0].id);
    assert.deepEqual(received.op, clear.operations[0]);
    assert.equal(received.textFormat, expected);
    assert.doesNotMatch(JSON.stringify(received), /Préparer|Travail|fiche/);
  }
  await f.restart();
  const back = await f.open();
  assert.equal(back.snapshot.revision, revision + 2);
  assert.deepEqual(back.snapshot.objects, [note, second].map(object => ({ ...object, ...empty })));
  assert.deepEqual(back.snapshot.textFormats, []);
  const reacted = await f.call(reactions + '?revision=' + back.snapshot.revision);
  assert.deepEqual(reacted.data.reactions, [{ kind: 'approve', count: 1, mine: true }]);
  assert.equal((await f.scene()).comments.find(comment => comment.id === added.data.comment.id)?.objectId, note.id);
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const receipts = db.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND revision > ?').all(f.id, revision);
    assert.equal(receipts.length, 2);
    assert.doesNotMatch(JSON.stringify(receipts), /Préparer|Travail|fiche/);
  } finally { db.close(); }
  const altered = structuredClone(clear);
  altered.stickyClear.items[0].tags = ['Autre'];
  await refused(back, altered, 'operation_id_conflict');
  back.client.send(clear);
  const ack = await back.client.next(event => event.type === 'ack' && event.opId === clear.operations.at(-1).id);
  assert.equal(ack.revision, revision + 2);
  const projected = await f.open(f.reader, ['richText']);
  const undo = batch(back, originals, ack.revision, 'restore');
  const restored = await applied(back, undo);
  assert.deepEqual(restored.map(entry => entry.textFormat), [format, null]);
  const event = await projected.client.next(message => message.op?.id === undo.operations[0].id);
  assert.deepEqual(event.textFormat, { version: 1, label: { basis: note.text, runs: [{ start: 0, end: 4, bold: true }] } });
  const refreshed = await f.open();
  assert.deepEqual(refreshed.snapshot.textFormats, [{ objectId: note.id, format }]);
  assert.deepEqual(refreshed.snapshot.objects, [note, { ...empty, ...second }]);
  await applied(refreshed, batch(refreshed, originals));
  assert.equal((await f.scene()).revision, revision + 6);
});

const styles = { fontSize: null, fontWeight: null, fontStyle: null, textAlign: null, textColor: null };
const looked = (command, looks, sizes) => ({ ...command,
  stickyClear: { ...command.stickyClear, items: command.stickyClear.items.map((item, index) => ({ ...item, look: looks[index] })) },
  operations: command.operations.map((operation, index) => ({ ...operation, patch: { ...operation.patch,
    ...(command.stickyClear.direction === 'clear' ? { ...styles, ...sizes[index] } : looks[index]) } })) });

test('clear also returns each note to its original size and style, and restore gives both back', async t => {
  const plain = { type: 'sticky', y: 20, fill: '#adcaee', strokeWidth: 2 };
  const wide = { ...plain, id: 'large', text: 'Large', x: 0, w: 400, h: 200, fontSize: 30, fontWeight: 'bold', fontStyle: 'italic', textAlign: 'left', textColor: '#aa3322' };
  const round = { ...plain, id: 'rond', text: 'Rond', x: 500, w: 90, h: 90, shape: 'ellipse' };
  const kept = { ...plain, id: 'grille', text: 'Taille gardée', x: 700, w: 90, h: 90, fontSize: 12 };
  const notes = [wide, round, kept];
  const f = await fixture(t, notes);
  const [author, viewer] = await Promise.all([f.open(), f.open(f.reader)]);
  assert.equal(author.snapshot.stickyClearLook, true);
  const looks = notes.map(({ w, h, ...item }) => ({ ...(item.id !== kept.id && { w, h }), ...Object.fromEntries(Object.keys(styles).map(field => [field, item[field] ?? null])) }));
  const sizes = [{ w: 267, h: 160 }, { w: 160, h: 160 }, {}];
  const { revision } = author.snapshot;
  const command = () => looked(batch(author, notes), looks, sizes);
  const altered = change => { const next = structuredClone(command()); change(next); return next; };
  await refused(viewer, { ...command(), draftScope: author.draftScope }, 'write_scope_changed');
  for (const change of [
    next => { next.operations[0].patch.w = 900; },
    next => { next.operations[0].patch.fontSize = 200; },
    next => { next.operations[0].patch.fill = '#ffffff'; },
    next => { delete next.operations[0].patch.h; },
    next => { delete next.stickyClear.items[0].look.h; },
    next => { next.stickyClear.items[0].look.fill = null; },
    next => { next.stickyClear.items[0].look.fontWeight = 'énorme'; },
    next => { next.stickyClear.items[0].look.w = 0; },
    next => { next.stickyClear.items[0].look = null; },
  ]) await refused(author, altered(change));
  // Le format, la taille et le style se comparent aussi à l’objet enregistré.
  for (const change of [
    next => { next.operations[1].patch.w = 267; next.stickyClear.items[1].look.w = 91; },
    next => { next.stickyClear.items[0].look.w = 401; },
    next => { next.stickyClear.items[2].look.fontSize = 13; },
  ]) await refused(author, altered(change), 'sticky_clear_changed');
  assert.equal((await f.scene()).revision, revision);
  await applied(author, command());
  const content = { text: '', tags: [], linkUrl: null };
  assert.deepEqual((await f.scene()).objects, [
    { ...plain, id: 'large', x: 0, ...content, w: 267, h: 160 },
    { ...round, ...content, w: 160, h: 160 },
    { ...plain, id: 'grille', x: 700, w: 90, h: 90, ...content },
  ]);
  await applied(author, looked(batch(author, notes, revision + 3, 'restore'), looks, sizes));
  assert.deepEqual((await f.scene()).objects, notes.map(object => ({ ...object, tags: [], linkUrl: null })));
});

test('a note swaps its text for a sketch in one command, and the reverse command gives everything back', async t => {
  const written = { ...note, stickySketch: undefined };
  delete written.stickySketch;
  const f = await fixture(t, [written, second]);
  const [author, viewer] = await Promise.all([f.open(), f.open(f.reader)]);
  assert.equal(author.snapshot.stickyContentSwap, true);
  const formatted = await change(author, { ...update(note.id, {}), expectedText: note.text, observedRevision: author.snapshot.revision,
    expectedTextFormat: null, textFormat: format }, 'op-rich-text');
  const texte = { text: note.text, textFormat: format, stickySketch: null };
  const croquis = { text: '', textFormat: null, stickySketch: note.stickySketch };
  const swap = (before, after, observedRevision) => ({ type: 'op-batch-sticky-clear', id: randomUUID(), draftScope: author.draftScope,
    stickyClear: { direction: 'swap', observedRevision, items: [{ objectId: note.id, before, after }] },
    operations: [update(note.id, { text: after.text, stickySketch: after.stickySketch })] });
  const altered = edit => { const next = structuredClone(swap(texte, croquis, formatted)); edit(next); return next; };
  await refused(viewer, altered(() => {}), 'write_scope_changed');
  for (const edit of [
    next => { next.operations[0].patch.tags = []; },
    next => { next.operations[0].patch.text = 'Autre'; },
    next => { next.operations[0].objectId = second.id; },
    next => { next.stickyClear.items[0].after.stickySketch = [[[2000, 0]]]; next.operations[0].patch.stickySketch = [[[2000, 0]]]; },
    next => { next.stickyClear.items[0].after = structuredClone(next.stickyClear.items[0].before); next.operations[0].patch = { text: note.text, stickySketch: null }; },
    next => { next.stickyClear.items.push(next.stickyClear.items[0]); next.operations.push(update(note.id, next.operations[0].patch)); },
  ]) await refused(author, altered(edit));
  await refused(author, altered(next => { next.stickyClear.items[0].before.text = 'Autre'; next.stickyClear.items[0].before.textFormat = null; }), 'sticky_clear_changed');
  const [drawn] = await applied(author, swap(texte, croquis, formatted));
  assert.equal(drawn.textFormat, null);
  // Les étiquettes et le lien ne sont ni du texte ni un croquis : ils restent.
  assert.deepEqual((await f.scene()).objects[0], { ...written, text: '', stickySketch: note.stickySketch });
  const [back] = await applied(author, swap(croquis, texte, formatted + 1));
  assert.deepEqual(back.textFormat, format);
  assert.deepEqual((await f.scene()).objects[0], written);
});

test('only negotiated editors can clear, with complete distinct notes, exact snapshots and reversible inputs', async t => {
  const group = [note, second].map(object => ({ ...object, groupId: 'paire' }));
  const rect = { id: 'rect', type: 'rect', text: 'Texte', x: 0, y: 210, w: 60, h: 60 };
  const blank = { id: 'vide', type: 'sticky', x: 400, y: 20, w: 50, h: 50 };
  const f = await fixture(t, [...group, rect, blank]);
  const [editor, legacy, viewer] = await Promise.all([f.open(), f.open(undefined, ['stickyClearBatches']), f.open(f.reader)]);
  assert.equal(legacy.snapshot.stickyClearBatches, undefined);
  const initial = await f.scene();
  const build = () => batch(editor, group);
  await refused(legacy, batch(legacy, group));
  await refused(viewer, { ...batch(viewer, group), draftScope: editor.draftScope }, 'write_scope_changed');
  await refused(editor, { ...build(), draftScope: randomUUID() }, 'write_scope_changed');
  await refused(editor, { ...build(), type: 'op-batch' });
  const { stickyClear, ...ordinary } = build();
  await refused(editor, { ...ordinary, type: 'op-batch' });
  await refused(editor, batch(editor, []));
  await refused(editor, batch(editor, [blank]));
  await refused(editor, batch(editor, [...group, rect]), 'sticky_clear_changed');
  await refused(editor, batch(editor, [note]), 'sticky_clear_changed');
  await refused(editor, batch(editor, [note, note]));
  await refused(editor, batch(editor, group, initial.revision + 1), 'sticky_clear_changed');
  await refused(editor, batch(editor, group, initial.revision, 'restore'), 'sticky_clear_changed');
  for (const change of [{ text: 'Autre' }, { tags: [] }, { linkUrl: null }, { textFormat: format }]) {
    await refused(editor, batch(editor, [{ ...note, ...change }, second]), 'sticky_clear_changed');
  }
  for (const change of [{ tags: ['!'] }, { tags: ['Tâche', 'tâche'] }, { linkUrl: 'javascript:void(0)' },
    { textFormat: { version: 1, label: { ...format.label, basis: 'Texte différent' } } }]) {
    await refused(editor, batch(editor, [{ ...note, ...change }, second]));
  }
  for (const mutate of [
    command => { command.operations[0].patch.text = 'Injecté'; },
    command => { command.operations[0].expectedTags = []; },
    command => { command.operations[0].patch.fill = '#abcdef'; },
    command => { command.operations[1].id = command.operations[0].id; },
    command => { command.operations.reverse(); },
    command => { command.stickyClear.extra = true; },
  ]) {
    const command = build();
    mutate(command);
    await refused(editor, command);
  }
  assert.deepEqual(await f.scene(), initial);
  await applied(editor, build());
  assert.equal((await f.scene()).revision, initial.revision + 2);
});

test('target changes including ABA and replacement block the whole batch, but unrelated writes do not', async t => {
  const other = { ...second, id: 'other', y: 320 };
  const f = await fixture(t, [note, second, other]);
  const author = await f.open();
  const peer = await f.open();
  const objects = [note, second];
  const pending = batch(author, objects);
  await change(peer, update(second.id, { x: 400 }));
  const reverted = await change(peer, update(second.id, { x: second.x }));
  await refused(author, pending, 'sticky_clear_changed');
  const stale = batch(author, objects, reverted);
  await change(peer, { kind: 'delete', objectId: second.id, id: randomUUID() });
  const recreated = await change(peer, { kind: 'create', id: randomUUID(), object: second });
  await refused(author, stale, 'sticky_clear_changed');
  assert.equal((await f.scene()).revision, recreated);
  const ready = batch(author, objects, recreated);
  const outside = await change(peer, update(other.id, { x: 600 }));
  const committed = await applied(author, ready);
  assert.equal(committed.at(-1).revision, outside + 2);
  const undo = batch(author, objects, outside + 2, 'restore');
  const locked = await change(peer, update(second.id, { locked: true }));
  await refused(author, batch(author, objects, locked, 'restore'), 'object_locked');
  await change(peer, update(second.id, { locked: false }));
  await refused(author, undo, 'sticky_clear_changed');
  const current = await f.scene();
  assert.equal(current.objects.find(object => object.id === note.id).text, '');
  assert.equal(current.revision, locked + 1);
});

test('neither direction may exceed 128 KiB UTF-8 and at most 200 distinct notes may change', async t => {
  const objects = Array.from({ length: 5 }, (_, i) => ({ ...second, id: 'n' + i, text: 'é'.repeat(8000) }));
  const f = await fixture(t, objects);
  const author = await f.open();
  const forward = batch(author, objects);
  const backward = batch(author, objects, author.snapshot.revision, 'restore');
  assert.ok(Buffer.byteLength(JSON.stringify(forward)) <= 128 * 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(backward)) > 128 * 1024);
  assert.ok(JSON.stringify(backward).length < 128 * 1024);
  await refused(author, forward);
  await refused(author, backward);
  await refused(author, batch(author, Array.from({ length: 201 }, (_, i) => ({ ...second, id: 'n' + i }))));
  assert.equal((await f.scene()).revision, author.snapshot.revision);
  await applied(author, batch(author, objects.slice(0, 4)));
});

test('the byte budget reserves UUIDs and the full revision on restore, including for short incoming IDs', async t => {
  const objects = Array.from({ length: 5 }, (_, i) => ({ ...second, id: 'n' + i, text: i === 4 ? '' : 'é'.repeat(7900) }));
  const f = await fixture(t, objects);
  const author = await f.open();
  const limit = 128 * 1024;
  const bytes = () => Buffer.byteLength(JSON.stringify(batch(author, objects, Number.MAX_SAFE_INTEGER, 'restore')));
  const last = objects.at(-1);
  // One extra ASCII character occupies a byte in the guard and one in the restored patch.
  const length = Math.floor((limit - bytes()) / 2);
  last.text = 'z'.repeat(length + 1);
  assert.ok(bytes() > limit && bytes() <= limit + 2);
  const revision = await change(author, update(last.id, { text: last.text }));
  const oversized = batch(author, objects, revision);
  oversized.id = 'short';
  oversized.operations.forEach((op, i) => { op.id = 'op' + i; });
  author.client.send(oversized);
  const failure = await author.client.next(event => event.id === oversized.id || event.op?.id === oversized.operations[0].id);
  assert.equal(failure.code, 'invalid_request', failure.type);
  assert.equal((await f.scene()).revision, revision);
  last.text = 'z'.repeat(length);
  assert.ok(bytes() <= limit && bytes() >= limit - 1);
  const ready = await change(author, update(last.id, { text: last.text }));
  const cleared = await applied(author, batch(author, objects, ready));
  await applied(author, batch(author, objects, cleared.at(-1).revision, 'restore'));
  assert.equal((await f.scene()).objects.find(item => item.id === last.id).text, last.text);
});

test('facilitator locks reject the whole selection and workshops allow receipts but no fresh writes', async t => {
  const frames = ['Nord', 'Sud'].map((id, i) => ({ id, text: id, type: 'frame', x: i * 800, y: 0, w: 600, h: 400 }));
  const notes = [{ ...note, frameParentId: frames[0].id }, second];
  const untouched = { ...second, id: 'outside', x: 700 };
  const f = await fixture(t, [...frames, ...notes, untouched]);
  const author = await f.open();
  const { client, draftScope } = author;
  const lock = async mode => {
    const path = '/object-lock/' + second.id;
    const state = await f.call(path);
    assert.equal(state.status, 200, state.data.message);
    const { generation, token } = state.data;
    const result = await f.call(path, 'PUT', { operationId: randomUUID(), draftScope, expectedGeneration: generation, expectedToken: token, mode });
    assert.equal(result.status, 200, result.data.message);
  };
  await lock('facilitator');
  const held = await f.scene();
  await refused(author, batch(author, notes, held.revision), 'object_locked');
  assert.deepEqual(await f.scene(), held);
  await lock('open');
  const before = await f.scene();
  // Lose the answer on the writing socket and observe the commit from another connection.
  const writer = await f.open();
  const clear = batch(writer, notes, before.revision);
  writer.client.send(clear);
  const published = await client.next(message => message.op?.id === clear.operations.at(-1).id);
  await writer.client.close();
  const restore = batch(author, notes, published.revision, 'restore');
  const duringWorkshop = async () => {
    const reconnected = await f.open();
    reconnected.client.send(clear);
    for (const [index, op] of clear.operations.entries()) {
      const result = await reconnected.client.next(message => message.opId === op.id || message.id === clear.id);
      assert.deepEqual(result, { type: 'ack', opId: op.id, revision: before.revision + index + 1 });
    }
    await refused(reconnected, { ...clear, draftScope: randomUUID() }, 'write_scope_changed');
    await refused(reconnected, batch(reconnected, [untouched]), 'sticky_clear_unavailable');
    await refused(reconnected, restore, 'sticky_clear_unavailable');
    await reconnected.client.close();
    assert.equal((await f.scene()).revision, published.revision);
  };
  client.send({ type: 'shared-presentation-start', draftScope });
  const { presentation } = await client.next(message => message.type === 'shared-presentation' && message.presentation);
  await duringWorkshop();
  client.send({ type: 'shared-presentation-stop', draftScope, id: presentation.id });
  await client.next(message => message.type === 'shared-presentation' && !message.presentation);
  client.send({ type: 'breakout-start', draftScope, rooms: frames.map(({ id: frameId, text }) => ({ frameId, name: text })), assignments: [] });
  const { session } = await client.next(message => message.type === 'breakout-state' && message.session);
  await duringWorkshop();
  client.send({ type: 'breakout-stop', draftScope, id: session.id });
  await client.next(message => message.type === 'breakout-state' && !message.session);
  const started = await f.call('/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  await duringWorkshop();
  assert.equal((await f.call('/private-workshop', 'POST', { action: 'close', roundId: started.data.round.id })).status, 200);
  const fresh = await f.open();
  await applied(fresh, restore);
  const restored = await f.scene();
  assert.equal(restored.revision, published.revision + notes.length);
  assert.deepEqual(restored.objects, before.objects.map(object => object.id === second.id ? { ...empty, ...object } : object));
});

test('a selection of 200 including empty notes stays complete and reversible', async t => {
  const notes = Array.from({ length: 200 }, (_, i) =>
    ({ ...second, id: 'note-' + i, tags: i === 199 ? ['Dernière'] : [], groupId: 'group' }));
  const f = await fixture(t, notes);
  const author = await f.open();
  const forward = batch(author, notes);
  const events = await applied(author, forward);
  assert.equal(events.at(-1).revision, author.snapshot.revision + notes.length);
  const undo = batch(author, notes, events.at(-1).revision, 'restore');
  await applied(author, undo);
  const scene = await f.scene();
  assert.equal(scene.revision, author.snapshot.revision + 2 * notes.length);
  assert.deepEqual(scene.objects.find(item => item.id === notes.at(-1).id).tags, ['Dernière']);
});

test('a linked copy cannot be cleared as if it were the original note', async t => {
  const f = await fixture(t, [note]);
  const author = await f.open();
  const source = await f.importBoard([{ ...second, text: 'Source' }]);
  assert.equal(source.status, 201);
  const linked = await f.call('/synced-copies', 'POST', { id: randomUUID(), draftScope: author.draftScope,
    sourceBoardId: source.data.board.id, sourceObjectId: second.id, x: 320, y: 240 });
  assert.equal(linked.status, 201, linked.data.message);
  const before = await f.scene();
  await refused(author, batch(author, before.objects, before.revision), 'synced_copy_read_only');
  assert.deepEqual(await f.scene(), before);
});
