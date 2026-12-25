
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { visitorNoteOperation } from '../../server/visitor-note-operations.mjs';
import { temporaryDatabase } from './support.mjs';

const capabilities = { freeText: true, basicShapes: true, shapeColors: true };
const lifetime = 60 * 60 * 1_000;
const object = (type, fields = {}) => ({ id: randomUUID(), type, x: 0, y: 0, w: 140, h: 110, ...fields });

async function fixture(t) {
  const database = await temporaryDatabase();
  const open = () => createStore(database.path, undefined, undefined, undefined, {
    visitorLinksEnabled: true, visitorContributionEnabled: true,
  });
  let store = open();
  t.after(async () => { store.close(); await database.close(); });
  const owner = store.createUser('Membre synthétique', 'owner@example.test', 'fixture-unused');
  const sticky = object('sticky', { text: 'Post-it synthétique' });
  const label = object('text', { text: 'Texte synthétique' });
  const rect = object('rect', { shape: 'rectangle' });
  const protectedShape = object('ellipse', { linkUrl: 'https://fixture.example.test/interne' });
  const board = store.importBoard(owner.id, 'Flux visiteur synthétique', [sticky, label, rect, protectedShape]);
  const { draftScope } = store.snapshot(board.id, owner.id);
  const primary = store.visitorLinks.create(board.id, owner.id, lifetime, null, 'contribute');

  function admit(admission) {
    const { token } = store.visitorLinks.redeem(admission.token, null);
    const sessionHash = visitorSessionHash({ headers: { cookie: '__Host-canevif_visitor=' + token } });
    return { sessionHash, linkId: admission.link.id };
  }

  const a = admit(primary);
  const b = admit(primary);
  const snapshot = (actor = a, caps = capabilities) => store.visitorLinks.projectionSnapshot(actor.sessionHash, actor.linkId, caps);
  function delta(basis, actor = a, caps = capabilities) {
    return store.visitorLinks.projectionDelta(actor.sessionHash, actor.linkId, caps, basis);
  }
  function memberWrite(target, patch) {
    return store.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'update', objectId: target.id, patch }, draftScope);
  }
  function visitorWrite(actor, target, expected, patch, shapeColor) {
    const base = snapshot(actor).snapshot;
    const generation = [...base.contribution.notes, ...base.contribution.freeText.objects, ...base.contribution.basicShapes.objects]
      .find(entry => entry.id === target.id).createdRevision;
    const request = visitorNoteOperation({ id: randomUUID(), kind: 'update', objectId: target.id, expectedCreatedRevision: generation,
      ...(target.type !== 'sticky' && { objectType: target.type }), ...(shapeColor && { shapeColor }), expected, patch }, true, true, true);
    const [state] = store.visitorLinks.liveStates([actor]);
    return store.visitorLinks.writeNote(actor.sessionHash, actor.linkId, request, state.scope).receipt;
  }

  function restart() {
    store.close();
    store = open();
  }
  return { database, get store() { return store; }, board, owner, primary, a, b, admit, sticky, label, rect, protectedShape,
    snapshot, delta, memberWrite, visitorWrite, restart };
}

function merge(snapshot, result) {
  const { basis, projection } = result;
  const objects = new Map(projection.objects.map(object => [object.id, object]));
  const { contribution } = snapshot;
  return { ...snapshot, revision: basis.revision, version: basis.version,
    objects: snapshot.objects.map(object => objects.get(object.id) ?? object),
    contribution: { ...contribution, history: projection.history,
      ...(projection.freeTextHistory && { freeText: { ...contribution.freeText, history: projection.freeTextHistory } }),
      ...(projection.basicShapesHistory && { basicShapes: { ...contribution.basicShapes, history: projection.basicShapesHistory } }),
      ...(projection.shapeColorsHistory && { shapeColors: { ...contribution.shapeColors, history: projection.shapeColorsHistory } }) } };
}

test('visitor projection merges canonical member and guest changes with separate v8 history and legacy snapshots', async t => {
  const f = await fixture(t);
  const colored = f.visitorWrite(f.b, f.rect, { fill: null }, { fill: '#112233' }, 'fill');
  const a = f.snapshot();
  const b = f.snapshot(f.b);
  const legacy = f.snapshot(f.b, { basicShapes: true });
  assert.equal(legacy.snapshot.contribution.history.undo, null);
  assert.equal(b.snapshot.contribution.history.undo, colored.operationId);
  assert.equal(b.snapshot.contribution.shapeColors.history.undo, 'fill');
  assert.deepEqual(f.delta(a.basis), { kind: 'unchanged' });
  assert.deepEqual(f.delta(a.basis, f.b), { kind: 'refresh' });
  assert.deepEqual(f.delta(b.basis, f.b, { basicShapes: true }), { kind: 'refresh' });
  assert.deepEqual(f.store.visitorLinks.snapshot(f.a.sessionHash, null, f.a.linkId, true, true, true), a.snapshot);
  assert.deepEqual(f.store.visitorLinks.snapshot(f.a.sessionHash, a.snapshot.version, f.a.linkId, true, true, true),
    { unchanged: true, linkId: f.a.linkId, expiresAt: a.snapshot.expiresAt, version: a.snapshot.version, role: 'contribute' });

  f.memberWrite(f.sticky, { text: 'Écriture membre' });
  const moved = f.visitorWrite(f.a, f.label, { x: 0, y: 0 }, { x: 50, y: 60 });
  f.memberWrite(f.rect, { x: 8, y: 16, w: 160, h: 140 });
  f.memberWrite(f.sticky, { text: 'Dernier texte visible' });

  const aResult = f.delta(a.basis);
  const bResult = f.delta(b.basis, f.b);
  assert.equal(aResult.kind, 'delta');
  assert.equal(bResult.kind, 'delta');
  assert.equal(aResult.basis.revision - a.basis.revision, 4);
  assert.equal(aResult.projection.objects.length, 3);
  assert.ok(aResult.basis.budget > a.basis.budget);
  assert.equal(aResult.projection.history.undo, moved.operationId);
  assert.equal(bResult.projection.history.undo, colored.operationId);
  assert.equal(aResult.projection.shapeColorsHistory.undo, null);
  assert.equal(bResult.projection.shapeColorsHistory.undo, 'fill');
  assert.ok(JSON.stringify(aResult).includes('Dernier texte visible'));
  assert.ok(!JSON.stringify(aResult.projection).includes('fixture.example.test'));
  assert.ok(!JSON.stringify(aResult.projection).includes('visitorShapeColor'));
  assert.deepEqual(merge(a.snapshot, aResult), f.snapshot().snapshot);
  assert.deepEqual(merge(b.snapshot, bResult), f.snapshot(f.b).snapshot);
  assert.deepEqual(f.delta(aResult.basis), { kind: 'unchanged' });
  const legacyResult = f.delta(legacy.basis, f.b, { basicShapes: true });
  assert.equal(legacyResult.kind, 'delta');
  assert.equal(legacyResult.projection.history.undo, null);
  assert.equal(Object.hasOwn(legacyResult.projection, 'shapeColorsHistory'), false);
  assert.deepEqual(merge(legacy.snapshot, legacyResult), f.snapshot(f.b, { basicShapes: true }).snapshot);
});

test('visitor projection falls back on metadata, unsupported object projection, journal gaps and budgets', async t => {
  const f = await fixture(t);
  let base = f.snapshot();
  f.store.startViews.set(f.board.id, f.owner.id, { x: 32, y: 5, zoom: 1 });
  assert.equal(f.snapshot().snapshot.revision, base.snapshot.revision);
  assert.deepEqual(f.delta(base.basis), { kind: 'refresh' });
  base = f.snapshot();
  f.memberWrite(f.protectedShape, { x: 13, y: 15 });
  assert.deepEqual(f.delta(base.basis), { kind: 'refresh' });
  base = f.snapshot();
  f.memberWrite(f.rect, { fill: '#ddeeff' });
  assert.deepEqual(f.delta(base.basis), { kind: 'refresh' });
  base = f.snapshot();
  const moved = f.memberWrite(f.rect, { x: 13, y: 15 });
  assert.equal(f.delta(base.basis).kind, 'delta');
  assert.deepEqual(f.delta({ ...base.basis, budget: 16 * 1024 * 1024 - 1 }), { kind: 'refresh' });
  const db = new DatabaseSync(f.database.path);
  try {
    db.prepare('DELETE FROM board_operations WHERE board_id = ? AND revision = ?').run(f.board.id, moved.revision);
    assert.deepEqual(f.delta(base.basis), { kind: 'refresh' });
  } finally { db.close(); }
  base = f.snapshot();
  f.memberWrite(f.sticky, { text: '界'.repeat(6_500) });
  assert.deepEqual(f.delta(base.basis), { kind: 'refresh' });
  assert.equal(f.snapshot().snapshot.objects.find(object => object.id === f.sticky.id).text.length, 6_500);
  base = f.snapshot();
  for (let index = 0; index < 129; index++) f.memberWrite(f.rect, { x: index + 20, y: index + 10 });
  assert.deepEqual(f.delta(base.basis), { kind: 'refresh' });
});

test('visitor projection falls back on format sidecars and history discarded at the same revision', async t => {
  const f = await fixture(t);
  const own = f.visitorWrite(f.a, f.sticky, { text: f.sticky.text }, { text: 'Modification invitée' });
  f.memberWrite(f.sticky, { text: 'Intervention membre' });
  f.memberWrite(f.sticky, { text: 'Modification invitée' });
  const retained = f.snapshot();
  assert.equal(retained.snapshot.contribution.history.undo, own.operationId);
  const undo = visitorNoteOperation({ id: randomUUID(), kind: 'undo', targetOperationId: own.operationId });
  const [state] = f.store.visitorLinks.liveStates([f.a]);
  assert.throws(() => f.store.visitorLinks.writeNote(f.a.sessionHash, f.a.linkId, undo, state.scope), { code: 'visitor_history_conflict' });
  assert.equal(f.snapshot().snapshot.revision, retained.snapshot.revision);
  assert.notEqual(f.snapshot().snapshot.version, retained.snapshot.version);
  assert.deepEqual(f.delta(retained.basis), { kind: 'refresh' });

  const text = object('text', { text: 'Texte enrichi' });
  const now = Date.now();
  const sessionHash = 'a'.repeat(64);
  f.store.replaceSession(null, sessionHash, f.owner.id, now, now + lifetime, 'password');
  const board = f.store.importBoard(f.owner.id, 'Format de recette', [text], {
    textFormats: [{ objectId: text.id, format: { version: 1, label: { basis: text.text,
      runs: [{ start: 0, end: 5, bold: true, link: 'https://fixture.example.test/interne' }] } } }],
  }, undefined, { sessionHash });
  const visitor = f.admit(f.store.visitorLinks.create(board.id, f.owner.id, lifetime, null, 'contribute'));
  const rich = f.snapshot(visitor);
  assert.ok(rich.snapshot.textFormats.length);
  assert.ok(!JSON.stringify(rich.snapshot.textFormats).includes('fixture.example.test'));
  const { draftScope } = f.store.snapshot(board.id, f.owner.id);
  f.store.applyOperation(board.id, f.owner.id, { id: randomUUID(), kind: 'update', objectId: text.id, patch: { x: 8, y: 10 } }, draftScope);
  assert.deepEqual(f.delta(rich.basis, visitor), { kind: 'refresh' });
});

test('visitor projection gives a reader no contribution and rejects a different visit, expiry and post-restart revocation', async t => {
  const f = await fixture(t);
  const base = f.snapshot();
  const readingBoard = f.store.createBoard(f.owner.id, 'Autre tableau de lecture');
  const reader = f.admit(f.store.visitorLinks.create(readingBoard.id, f.owner.id, lifetime, null, 'read'));
  const viewer = f.snapshot(reader);
  assert.equal(viewer.basis.writable, false);
  assert.notEqual(viewer.basis.scope, base.basis.scope);
  assert.equal(Object.hasOwn(viewer.snapshot, 'contribution'), false);
  // La base d’une visite n’ouvre jamais le flux d’une autre, dans un sens comme dans l’autre.
  assert.deepEqual(f.delta(base.basis, reader), { kind: 'refresh' });
  assert.deepEqual(f.delta(viewer.basis), { kind: 'refresh' });
  assert.deepEqual(f.delta({ ...base.basis, boardId: readingBoard.id }, reader), { kind: 'refresh' });
  assert.deepEqual(f.delta(base.basis, { ...f.a, linkId: reader.linkId }), { kind: 'ended' });

  const db = new DatabaseSync(f.database.path);
  try {
    db.prepare('UPDATE board_visitor_sessions SET expires_at = 0 WHERE token_hash = ?').run(f.b.sessionHash);
  } finally { db.close(); }
  assert.deepEqual(f.delta(base.basis, f.b), { kind: 'ended' });
  assert.throws(() => f.snapshot(f.b), { code: 'visitor_access_unavailable' });
  f.store.visitorLinks.revoke(f.board.id, f.owner.id, f.a.linkId);
  f.restart();
  assert.deepEqual(f.delta(base.basis), { kind: 'ended' });
  assert.throws(() => f.snapshot(), { code: 'visitor_access_unavailable' });
});
