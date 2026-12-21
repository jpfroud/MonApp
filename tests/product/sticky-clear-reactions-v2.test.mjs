import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore, installStickyReactionCounterMigration, installStickyReactionCompensationMigration } from '../../server/store.mjs';
import { createStickyReactionCompensation, stickyClearReactionBatchInput, stickyClearReactionBatchType, stickyClearReactionContentHash } from '../../server/sticky-clear-reactions.mjs';
import { publicOperation } from '../../server/live.mjs';
import { stickyReactionCompensationReceipts as receipts, stickyReactionCompensationNotes as notes,
  stickyReactionCompensationEntries as entries, stickyReactionCompensationConsistent } from '../../server/sticky-reaction-compensation-schema.mjs';
import { stickyReactionCounterTable } from '../../server/sticky-reaction-counter-schema.mjs';
import { richTextOperationInput } from '../../server/validation.mjs';
import { temporaryDatabase } from './support.mjs';

const empty = { text: '', tags: [], linkUrl: null };
const changed = { code: 'sticky_reaction_compensation_changed' };
const unavailable = { code: 'sticky_reaction_compensation_unavailable' };

async function fixture(t, { activate = true } = {}) {
  const file = await temporaryDatabase(), resources = [];
  t.after(async () => { try { for (const resource of resources.reverse()) resource.close(); } finally { await file.close(); } });
  let time = Date.now();
  createStore(file.path).close();
  const db = new DatabaseSync(file.path);
  resources.push(db);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2500;');
  const open = enabled => {
    const store = createStore(file.path, {}, { now: () => time }, undefined, { rolling: true, stickyClearReactionBatchesEnabled: enabled });
    resources.push(store);
    return store;
  };
  const first = open(true), second = open(true), old = open(false);
  if (activate) {
    installStickyReactionCounterMigration(db);
    for (const store of [first, second, old]) assert.equal(store.isDatabaseReady(), true);
    installStickyReactionCompensationMigration(db);
    for (const store of [first, second, old]) assert.equal(store.isDatabaseReady(), true);
  }
  function member(name) {
    const user = first.createUser(name, randomUUID() + '@example.test', 'fixture-unused');
    const sessionHash = randomUUID();
    first.replaceSession(null, sessionHash, user.id, Date.now(), Date.now() + 60_000);
    return { user, sessionHash, principal: { kind: 'member', accountId: user.id, accountPins: [user.id], sessionHash } };
  }
  const owner = member('Auteur'), reactor = member('Réacteur'), reader = member('Lecteur'), editor = member('Autre éditeur');
  const board = first.createBoard(owner.user.id, 'Compensation');
  for (const [member, role] of [[reactor, 'commenter'], [reader, 'viewer'], [editor, 'editor']]) first.grant(board.id, owner.user.id, member.user.email, role);
  const scene = (store = first) => store.snapshot(board.id, owner.user.id);
  const scope = scene().draftScope;
  const note = { id: randomUUID(), type: 'sticky', text: 'Préparer', tags: ['Travail'], linkUrl: 'https://example.test/fiche', x: 10, y: 20, w: 100, h: 110, fill: '#adcaee', fontSize: 24 };
  const other = { id: randomUUID(), type: 'sticky', ...empty, x: 180, y: 20, w: 100, h: 110 };
  const originals = [note, other];
  const apply = body => first.applyOperation(board.id, owner.user.id, { id: randomUUID(), ...body }, scope);
  for (const object of originals) apply({ kind: 'create', object });
  const generations = new Map(db.prepare('SELECT id, created_revision FROM board_objects WHERE board_id = ?').all(board.id).map(row => [row.id, row.created_revision]));
  const observe = id => ({ objectId: id, createdRevision: generations.get(id), counter: activate ? (db.prepare(`SELECT counter FROM ${stickyReactionCounterTable}
    WHERE board_id = ? AND object_id = ? AND created_revision = ?`).get(board.id, id, generations.get(id))?.counter ?? 0) : 0 });
  const react = (store, actor, object, kind, present) => store.stickyReactions.write(board.id, actor.user.id, actor.principal,
    object.id, { kind, present, createdRevision: generations.get(object.id) });
  const read = (object, actor = owner) => first.stickyReactions.read(board.id, actor.user.id, actor.principal, object.id, scene().revision).reactions;
  function command(direction = 'clear', chain = null, actor = owner, objects = originals) {
    const witnesses = chain ? new Map(chain.witnesses.map(witness => [witness.objectId, witness])) : new Map(objects.map(object => [object.id, observe(object.id)]));
    const items = objects.map(({ id, text = '', tags = [], linkUrl = null, textFormat = null }) => ({ ...witnesses.get(id), text, tags, linkUrl, textFormat }));
    return { type: stickyClearReactionBatchType, id: randomUUID(), draftScope: first.snapshot(board.id, actor.user.id).draftScope,
      stickyClear: { direction, observedRevision: chain?.observedRevision ?? scene().revision, items,
        rootOperationId: chain?.rootOperationId ?? null, previousOperationId: chain?.headOperationId ?? null },
      operations: items.map(({ objectId, text, tags, linkUrl }) => ({ id: randomUUID(), kind: 'update', objectId,
        patch: direction === 'restore' ? { text, tags, linkUrl } : { ...empty } })) };
  }
  const send = (wire, store = first, actor = owner, workshop = false) => store.applyStickyClearReactionBatch(board.id, actor.user.id,
    stickyClearReactionBatchInput(wire), wire.id, wire.draftScope, actor.sessionHash, actor.principal, workshop);
  return { db, first, second, old, owner, reactor, reader, editor, note, other, scope, board, scene, apply, observe, react, read, command, send,
    timeOffset: value => { time += value; }, state: () => ({ objects: scene().objects, revision: scene().revision,
      reactions: db.prepare('SELECT * FROM board_sticky_reactions ORDER BY 1,2,3,4,5').all(),
      ...(activate && { privateRows: [receipts, notes, entries].map(table => db.prepare(`SELECT * FROM ${table} ORDER BY 1,2,3`).all()) }) }) };
}

test('store-only V2 clears and restores content and private reactions atomically, supports exact receipts and redo', async t => {
  const f = await fixture(t);
  f.react(f.old, f.owner, f.note, 'approve', true);
  f.react(f.old, f.reactor, f.note, 'love', true);
  f.react(f.first, f.reactor, f.other, 'laugh', true);
  const original = f.state();
  const command = f.command();
  const cleared = f.send(command);
  assert.equal(cleared.duplicate, false);
  assert.equal(cleared.revisions.length, 2);
  assert.deepEqual(f.read(f.note), []);
  assert.deepEqual(f.read(f.other), []);
  assert.equal(f.scene().objects[0].text, '');
  assert.equal(f.scene().objects[0].fill, f.note.fill);
  assert.equal(f.scene().objects[0].fontSize, f.note.fontSize);
  assert.equal(stickyReactionCompensationConsistent(f.db), true);
  assert.equal(JSON.stringify(cleared).includes(f.reactor.user.id), false);
  for (const operation of command.operations) {
    const stored = JSON.parse(f.db.prepare('SELECT payload FROM board_operations WHERE board_id = ? AND operation_id = ?').get(f.board.id, operation.id).payload);
    assert.match(stored.stickyClearReactionBatchHash, /^[a-f0-9]{64}$/u);
    assert.match(stored.stickyClearReactionContentHash, /^[a-f0-9]{64}$/u);
    assert.deepEqual(publicOperation(stored), operation);
    assert.deepEqual(publicOperation({ ...stored, expectedText: 'private' }), operation);
  }
  assert.equal(JSON.stringify(f.first.nativeArchiveScene(f.board.id, f.owner.user.id, f.owner.principal)).includes(f.reactor.user.id), false);
  assert.deepEqual(f.send(command, f.second, f.owner, true), { ...cleared, duplicate: true });
  const restore = f.command('restore', cleared.reactionCompensation);
  const restored = f.send(restore, f.second);
  assert.deepEqual(f.scene().objects, original.objects);
  assert.deepEqual(f.state().reactions, original.reactions);
  assert.deepEqual(f.send(restore, f.first), { ...restored, duplicate: true });
  assert.deepEqual(f.send(command, f.second), { duplicate: true, revisions: cleared.revisions, reactionCompensation: null });
  const redo = f.command('redo', restored.reactionCompensation);
  const redone = f.send(redo);
  assert.deepEqual(f.read(f.note), []);
  assert.deepEqual(f.read(f.other), []);
  assert.equal(stickyReactionCompensationConsistent(f.db), true);
  assert.deepEqual(f.send(redo, f.second), { ...redone, duplicate: true });
  assert.throws(() => f.send({ ...redo, id: randomUUID() }), { code: 'operation_id_conflict' });
});

test('a previous V1 writer causes counter ABA and the whole V2 restore fails without partially restoring content', async t => {
  const f = await fixture(t);
  f.react(f.old, f.reactor, f.note, 'love', true);
  const clear = f.send(f.command());
  const restore = f.command('restore', clear.reactionCompensation);
  f.react(f.old, f.owner, f.other, 'laugh', true);
  f.react(f.old, f.owner, f.other, 'laugh', false);
  const before = f.state();
  assert.throws(() => f.send(restore), changed);
  assert.deepEqual(f.state(), before);
  assert.throws(() => f.send(restore, f.second), changed);
});

test('origin content, exact head revision, scope, editor membership, incarnation and workshop are fenced', async t => {
  const f = await fixture(t);
  f.react(f.old, f.reactor, f.note, 'love', true);
  const clear = f.send(f.command());
  const before = f.state();
  const forged = f.command('restore', clear.reactionCompensation);
  forged.stickyClear.items[0].text = 'Un autre texte';
  forged.operations[0].patch.text = 'Un autre texte';
  assert.throws(() => f.send(forged), unavailable);
  const otherEditor = f.command('restore', clear.reactionCompensation, f.editor);
  assert.throws(() => f.send(otherEditor, f.first, f.editor), unavailable);
  // Someone changed a target and reverted it. Updating observedRevision from a
  // fresh snapshot cannot launder the older confirmed receipt.
  f.apply({ kind: 'update', objectId: f.note.id, patch: { x: 50 } });
  f.apply({ kind: 'update', objectId: f.note.id, patch: { x: 10 } });
  const forgedRevision = f.command('restore', clear.reactionCompensation);
  forgedRevision.stickyClear.observedRevision = f.scene().revision;
  assert.throws(() => f.send(forgedRevision), changed);
  const beforeRestore = f.state();
  assert.throws(() => f.send(f.command('restore', clear.reactionCompensation), f.first, f.owner, true), { code: 'sticky_clear_unavailable' });
  assert.deepEqual(f.state(), beforeRestore);
  assert.deepEqual(f.scene().objects, before.objects);
});

test('reaction-only selections work, expired receipts are purged, durable replay stays acknowledged and new restore is refused', async t => {
  const f = await fixture(t);
  f.react(f.old, f.reactor, f.other, 'laugh', true);
  const command = f.command('clear', null, f.owner, [f.other]);
  const clear = f.send(command);
  assert.deepEqual(f.read(f.other), []);
  const restore = f.command('restore', clear.reactionCompensation, f.owner, [f.other]);
  f.timeOffset(1_800_000);
  f.first.pruneDeletedObjects();
  assert.equal(f.db.prepare(`SELECT count(*) AS count FROM ${receipts}`).get().count, 0);
  assert.deepEqual(f.send(command, f.second), { duplicate: true, revisions: clear.revisions, reactionCompensation: null });
  assert.throws(() => f.send(restore), unavailable);
  assert.deepEqual(f.read(f.other), []);
});

test('revoked reactor, stale initial witness, disabled entry point and private payload injection cannot mutate a board', async t => {
  const f = await fixture(t);
  f.react(f.old, f.reactor, f.note, 'love', true);
  const stale = f.command();
  f.react(f.old, f.owner, f.note, 'approve', true);
  assert.throws(() => f.send(stale), changed);
  const fresh = f.command();
  const before = f.state();
  assert.throws(() => f.send(fresh, f.old), { code: 'sticky_clear_reactions_unsupported' });
  assert.throws(() => f.send(fresh, f.first, f.reader), { code: 'forbidden' });
  const injected = structuredClone(fresh);
  injected.stickyClear.items[0].reactorId = f.reactor.user.id;
  assert.throws(() => f.send(injected), { code: 'invalid_request' });
  assert.deepEqual(f.state(), before);
  const clear = f.send(fresh);
  f.first.revoke(f.board.id, f.owner.user.id, f.reactor.user.email, f.owner.principal);
  const revoked = f.state();
  assert.throws(() => f.send(f.command('restore', clear.reactionCompensation)), unavailable);
  assert.deepEqual(f.state(), revoked);
});


test('rich note formatting, links and tags are restored exactly by the same private V2 receipt', async t => {
  const f = await fixture(t);
  const format = { version: 1, label: { basis: f.note.text, runs: [{ start: 0, end: 4, bold: true, link: f.note.linkUrl }],
    list: [{ start: 0, kind: 'bullet', depth: 1 }] } };
  f.first.applyRichText(f.board.id, f.owner.user.id, richTextOperationInput({ id: randomUUID(), kind: 'update', objectId: f.note.id,
    patch: {}, expectedText: f.note.text, observedRevision: f.scene().revision, expectedTextFormat: null, textFormat: format }),
  f.scope, f.owner.sessionHash, f.owner.principal, { lists: true, links: true });
  f.react(f.old, f.reactor, f.note, 'love', true);
  const formatted = { ...f.note, textFormat: format };
  const clear = f.send(f.command('clear', null, f.owner, [formatted]));
  assert.deepEqual(f.first.boardTextFormatsForSnapshot(f.board.id, f.scene().objects, { lists: true, links: true }), []);
  const restored = f.send(f.command('restore', clear.reactionCompensation, f.owner, [formatted]));
  assert.equal(restored.duplicate, false);
  assert.deepEqual(f.first.boardTextFormatsForSnapshot(f.board.id, f.scene().objects, { lists: true, links: true }), [{ objectId: f.note.id, format }]);
  assert.deepEqual(f.read(f.note), [{ kind: 'love', count: 1, mine: false }]);
});

test('schema and board retention limits refuse new compensation atomically while V1 commands remain available', async t => {
  const legacy = await fixture(t, { activate: false });
  const unsupported = legacy.command();
  const before = legacy.state();
  assert.throws(() => legacy.send(unsupported), { code: 'sticky_clear_reactions_unsupported' });
  assert.deepEqual(legacy.state(), before);
  const f = await fixture(t);
  // Fill the active cohort budget without artificially weakening the schema.
  for (let index = 0; index < 100; index++) {
    const cleared = f.send(f.command('clear', null, f.owner, [f.note]));
    f.send(f.command('restore', cleared.reactionCompensation, f.owner, [f.note]));
  }
  assert.equal(f.db.prepare(`SELECT count(*) AS count FROM ${receipts}`).get().count, 100);
  const capped = f.state();
  assert.throws(() => f.send(f.command('clear', null, f.owner, [f.note])), { code: 'sticky_reaction_compensation_full' });
  assert.deepEqual(f.state(), capped);
  f.timeOffset(1_800_000);
  f.send(f.command('clear', null, f.owner, [f.note]));
  assert.equal(f.db.prepare(`SELECT count(*) AS count FROM ${receipts}`).get().count, 1);
});

test('V2 undo message budget reserves exact long durable receipt IDs and full signed counter witnesses', () => {
  const items = Array.from({ length: 5 }, (_, i) => ({ objectId: 'n' + i, text: i === 4 ? '' : 'é'.repeat(7900), tags: [], linkUrl: null,
    textFormat: null, createdRevision: -Number.MAX_SAFE_INTEGER, counter: Number.MAX_SAFE_INTEGER }));
  const wire = { type: stickyClearReactionBatchType, id: randomUUID(), draftScope: randomUUID(), stickyClear: {
    direction: 'restore', observedRevision: Number.MAX_SAFE_INTEGER, rootOperationId: 'r'.repeat(128), previousOperationId: 'h'.repeat(128), items,
  }, operations: items.map(({ objectId, text, tags, linkUrl }) => ({ id: randomUUID(), kind: 'update', objectId, patch: { text, tags, linkUrl } })) };
  const bytes = () => Buffer.byteLength(JSON.stringify(wire));
  const limit = 128 * 1024;
  const last = items.at(-1), patch = wire.operations.at(-1).patch;
  last.text = patch.text = 'z'.repeat(Math.floor((limit - bytes()) / 2));
  assert.ok(bytes() <= limit && bytes() >= limit - 1);
  assert.doesNotThrow(() => stickyClearReactionBatchInput(wire));
  last.text = patch.text += 'z';
  assert.ok(bytes() > limit && bytes() <= limit + 2);
  assert.throws(() => stickyClearReactionBatchInput(wire), { code: 'invalid_request' });
});


test('guarded compensation advancement and final cohort re-read fail closed if an injected guard interrupts the transaction', async t => {
  const injections = [
    ['note update ignored', `BEFORE UPDATE ON ${notes} BEGIN SELECT RAISE(IGNORE); END`],
    ['receipt update ignored', `BEFORE UPDATE ON ${receipts} BEGIN SELECT RAISE(IGNORE); END`],
    ['receipt purged after update', `AFTER UPDATE ON ${receipts} BEGIN
      DELETE FROM ${receipts} WHERE board_id = NEW.board_id AND actor_id = NEW.actor_id AND receipt_id = NEW.receipt_id; END`],
  ];
  for (const [label, trigger] of injections) await t.test(label, async child => {
    const f = await fixture(child);
    f.react(f.old, f.reactor, f.note, 'love', true);
    const clear = f.send(f.command());
    const restore = f.command('restore', clear.reactionCompensation);
    const before = f.state();
    // TEMP trigger on this fixture connection only. It simulates a later
    // durable guard interrupting a prepared action, without changing the exact
    // bridge's persistent schema or attempting to bypass its rolling checks.
    f.db.exec(`CREATE TEMP TRIGGER injected_compensation_guard ${trigger};`);
    const service = createStickyReactionCompensation(f.db, { now: Date.now, eligibleReactor: () => true });
    const batch = stickyClearReactionBatchInput(restore), digest = stickyClearReactionContentHash(batch);
    f.db.exec('BEGIN IMMEDIATE');
    try {
      const finish = service.prepare(f.board.id, f.owner.user.id, f.scope, batch, digest);
      const head = batch.operations[0].id;
      const time = new Date().toISOString();
      f.db.prepare('INSERT INTO board_operations VALUES (?, ?, ?, ?, ?, ?)').run(f.board.id, before.revision + 1, f.owner.user.id,
        head, JSON.stringify({ ...batch.operations[0], stickyClearReactionContentHash: digest }), time);
      assert.throws(() => finish(head), unavailable);
    } finally { f.db.exec('ROLLBACK; DROP TRIGGER injected_compensation_guard;'); }
    assert.deepEqual(f.state(), before);
    assert.equal(stickyReactionCompensationConsistent(f.db), true);
    // The failed primitive never consumed the receipt or the original witness.
    assert.equal(f.send(restore).duplicate, false);
  });
});
