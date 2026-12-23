import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { applyVisitorProjection, visitorProjectionDelta } from '../../src/visitor-projection.ts';
import { temporaryDatabase } from './support.mjs';

const lifetime = 60 * 60 * 1_000;
const caps = { edits: true, wide: true };
const secretLink = 'https://fixture.example.test/interne';
const make = (type, fields = {}) => ({ id: randomUUID(), type, x: 0, y: 0, w: 140, h: 110, ...fields });

async function fixture(t, role = 'contribute') {
  const database = await temporaryDatabase();
  const store = createStore(database.path, undefined, undefined, undefined, { visitorLinksEnabled: true, visitorContributionEnabled: true });
  t.after(async () => { store.close(); await database.close(); });
  const owner = store.createUser('Membre synthétique', 'owner@example.test', 'fixture-unused');
  const session = 'a'.repeat(64), now = Date.now();
  store.replaceSession(null, session, owner.id, now, now + lifetime, 'password');
  const note = make('sticky', { text: 'Note', color: '#fff1a5' });
  const shape = make('rect', { x: 400, fill: '#ffffff', stroke: '#223344', strokeWidth: 2 });
  const line = make('connector', { points: [{ x: 0, y: 0 }, { x: 400, y: 0 }], w: 400, h: 1, fromId: note.id, toId: shape.id, color: '#223344', lineRoute: 'elbow' });
  const rich = make('text', { y: 300, text: 'Texte enrichi' });
  const linked = make('sticky', { y: 600, text: 'Avec adresse', color: '#fff1a5', linkUrl: secretLink });
  const zone = make('frame', { x: 900, w: 500, h: 400, text: 'Zone' });
  const board = store.importBoard(owner.id, 'Suivi étendu', [zone, note, shape, line, rich, linked], {
    textFormats: [{ objectId: rich.id, format: { version: 1, label: { basis: rich.text, runs: [{ start: 0, end: 5, bold: true, link: secretLink }] } } }],
  }, undefined, { sessionHash: session });
  const { draftScope } = store.snapshot(board.id, owner.id);
  const link = store.visitorLinks.create(board.id, owner.id, lifetime, null, role);
  const { token } = store.visitorLinks.redeem(link.token, null);
  const guest = { sessionHash: visitorSessionHash({ headers: { cookie: `__Host-monapp_visitor=${token}` } }), linkId: link.link.id };
  return { database, store, owner, board, note, shape, line, rich, linked, zone, link,
    write: operation => store.applyOperation(board.id, owner.id, { id: randomUUID(), ...operation }, draftScope),
    full: () => store.visitorLinks.projectionSnapshot(guest.sessionHash, guest.linkId, caps),
    delta: (basis, asked = caps) => store.visitorLinks.projectionDelta(guest.sessionHash, guest.linkId, asked, basis) };
}
/** Ce que la page affiche et ce qu’elle peut faire, sans tenir compte de l’ordre des droits. */
function shown({ contribution, ...scene }) {
  const byId = list => [...list ?? []].sort((left, right) => JSON.stringify(left) < JSON.stringify(right) ? -1 : 1);
  return { ...scene, textFormats: byId(scene.textFormats), textHighlights: byId(scene.textHighlights),
    ...(contribution && { edits: { ...contribution.edits, objects: byId(contribution.edits.objects), linkedTexts: byId(contribution.edits.linkedTexts) }, writable: contribution.writable }) };
}
const token = 'b'.repeat(64);
function receive(snapshot, { basis, projection }) {
  // Le message tel qu’il voyage, puis tel que la page le contrôle.
  const message = JSON.parse(JSON.stringify({ ...projection, fromRevision: snapshot.revision, revision: basis.revision, version: basis.version, ack: token }));
  assert.ok(visitorProjectionDelta(message), JSON.stringify(message).slice(0, 900));
  return applyVisitorProjection(snapshot, message);
}

for (const role of ['contribute', null]) test(`every kind of change leaves the page exactly as a whole reading would (${role ?? 'read'})`, async t => {
  const f = await fixture(t, role);
  let { snapshot, basis } = f.full();
  const added = make('sticky', { x: -300, text: 'Nouvelle', color: '#cbdcfa' });
  const later = make('ellipse', { x: -300, y: 300, fill: '#ffffff' });
  const changes = [
    [{ kind: 'update', objectId: f.note.id, patch: { x: 30, y: 40 } }],
    [{ kind: 'update', objectId: f.note.id, patch: { color: '#f5c8d3' } }],
    [{ kind: 'update', objectId: f.shape.id, patch: { fill: '#ddeeff', strokeWidth: 4 } }],
    [{ kind: 'update', objectId: f.line.id, patch: { handRoute: { axis: 'x', turns: [[.4, 9]] } } }],
    [{ kind: 'update', objectId: f.rich.id, patch: { x: 8, y: 310 } }],
    [{ kind: 'update', objectId: f.linked.id, patch: { x: 12, y: 610 } }],
    [{ kind: 'update', objectId: f.zone.id, patch: { text: 'Zone renommée' } }],
    [{ kind: 'create', object: added }, { kind: 'create', object: later }, { kind: 'update', objectId: added.id, expectedText: 'Nouvelle', patch: { text: 'Corrigée' } }],
    [{ kind: 'update', objectId: added.id, patch: { locked: true } }],
    [{ kind: 'update', objectId: added.id, patch: { locked: false } }],
    [{ kind: 'delete', objectId: f.line.id }, { kind: 'delete', objectId: f.rich.id }],
    // Supprimé puis recréé sous le même identifiant, comme le fait une annulation.
    [{ kind: 'delete', objectId: f.note.id }, { kind: 'create', object: { ...f.note, text: 'Revenue' } }],
    [{ kind: 'create', object: make('sticky', { text: 'Éphémère', color: '#fff1a5', id: 'ephemere' }) }, { kind: 'delete', objectId: 'ephemere' }],
  ];
  for (const operations of changes) {
    for (const operation of operations) f.write(operation);
    const answer = f.delta(basis);
    const label = JSON.stringify(operations).slice(0, 120);
    assert.equal(answer.kind, 'delta', label);
    assert.ok(!JSON.stringify(answer).includes('fixture.example.test'), label);
    snapshot = receive(snapshot, answer);
    assert.ok(snapshot, label);
    ({ basis } = answer);
    assert.deepEqual(shown(snapshot), shown(f.full().snapshot), label);
  }
  assert.deepEqual(f.delta(basis), { kind: 'unchanged' });
});

test('an unusual change, a gap, a heavy change or an older page still reads the whole board', async t => {
  const f = await fixture(t);
  const refused = { kind: 'refresh' };
  let { basis } = f.full();
  f.write({ kind: 'update', objectId: f.note.id, patch: { color: '#f5c8d3' } });
  // Une page ouverte avant cette version garde ses anciennes règles.
  assert.deepEqual(f.delta(basis, { edits: true }), refused);
  assert.equal(f.delta(basis).kind, 'delta');
  assert.deepEqual(f.delta({ ...basis, budget: 16 * 1024 * 1024 - 1 }), refused);
  ({ basis } = f.full());
  f.write({ kind: 'update', objectId: f.note.id, patch: { tags: ['Priorité'] } });
  assert.deepEqual(f.delta(basis), refused);
  ({ basis } = f.full());
  f.write({ kind: 'create', object: make('text', { text: '界'.repeat(6_500) }) });
  f.write({ kind: 'create', object: make('text', { text: '界'.repeat(6_500) }) });
  f.write({ kind: 'create', object: make('text', { text: '界'.repeat(6_500) }) });
  assert.deepEqual(f.delta(basis), refused);
  ({ basis } = f.full());
  const { revision } = f.write({ kind: 'update', objectId: f.note.id, patch: { x: 5, y: 5 } });
  const db = new DatabaseSync(f.database.path);
  try { db.prepare('DELETE FROM board_operations WHERE board_id = ? AND revision = ?').run(f.board.id, revision); } finally { db.close(); }
  assert.deepEqual(f.delta(basis), refused);
});

test('a closed link, a changed right and an incomplete message never update the page', async t => {
  const f = await fixture(t);
  const { snapshot, basis } = f.full();
  f.write({ kind: 'update', objectId: f.note.id, patch: { x: 5, y: 5 } });
  const { basis: next, projection } = f.delta(basis);
  const message = { ...projection, fromRevision: snapshot.revision, revision: next.revision, version: next.version, ack: token };
  assert.equal(applyVisitorProjection({ ...snapshot, revision: snapshot.revision + 1 }, message), undefined);
  assert.equal(applyVisitorProjection({ ...snapshot, objects: snapshot.objects.filter(({ id }) => id !== f.note.id) }, message), undefined);
  for (const wrong of [{ created: undefined }, { removed: [1] }, { objects: [{ id: 'x', type: 'sticky' }] }, { editable: [['x']] }, { textFormats: [{}] }]) {
    assert.equal(visitorProjectionDelta({ ...message, ...wrong }), false, JSON.stringify(wrong));
  }
  f.store.visitorLinks.changeRole(f.board.id, f.owner.id, f.link.link.id, { role: 'read', noteComments: false });
  assert.notEqual(f.delta(basis).kind, 'delta');
  f.store.visitorLinks.revoke(f.board.id, f.owner.id, f.link.link.id);
  assert.deepEqual(f.delta(basis), { kind: 'ended' });
});
