import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { applyVisitorProjection, visitorProjectionDelta } from '../../src/visitor-projection.ts';
import { accepted, covers, sticky, visitorBoardPath, visitorWorkshop } from '../support/visitor-guests.mjs';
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
  const guest = { sessionHash: visitorSessionHash({ headers: { cookie: `__Host-canevif_visitor=${token}` } }), linkId: link.link.id };
  return { database, store, owner, board, note, shape, line, rich, linked, zone, link,
    write: operation => store.applyOperation(board.id, owner.id, { id: randomUUID(), ...operation }, draftScope),
    full: () => store.visitorLinks.projectionSnapshot(guest.sessionHash, guest.linkId, caps),
    delta: (basis, asked = caps) => store.visitorLinks.projectionDelta(guest.sessionHash, guest.linkId, asked, basis) };
}
/** Ce que la page affiche et ce qu’elle peut faire, sans tenir compte de l’ordre des droits. */
function shown({ contribution, ...scene }) {
  const byId = list => [...list ?? []].sort((left, right) => JSON.stringify(left) < JSON.stringify(right) ? -1 : 1);
  return { ...scene, textFormats: byId(scene.textFormats), textHighlights: byId(scene.textHighlights),
    ...(contribution && { notes: byId(contribution.notes), edits: { ...contribution.edits, objects: byId(contribution.edits.objects), linkedTexts: byId(contribution.edits.linkedTexts) }, writable: contribution.writable }) };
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

test('the last tagged note takes its colour away, and a note given back can be commented again', async t => {
  const f = await fixture(t);
  let { snapshot, basis } = f.full();
  const tagged = make('sticky', { text: 'Étiquetée', color: '#fff1a5' });
  // La couleur connue de la page, comme si un post-it étiqueté y était déjà.
  snapshot = { ...snapshot, objects: snapshot.objects.map(object => object.id === f.note.id ? { ...object, tags: ['Urgent'] } : object), tagColors: [{ label: 'Urgent', color: '#ff0000' }] };
  f.write({ kind: 'update', objectId: f.shape.id, patch: { x: 420 } });
  let answer = f.delta(basis);
  snapshot = receive(snapshot, answer);
  assert.deepEqual(snapshot.tagColors, [{ label: 'Urgent', color: '#ff0000' }]);
  f.write({ kind: 'delete', objectId: f.note.id });
  f.write({ kind: 'create', object: tagged });
  answer = f.delta(answer.basis);
  snapshot = receive(snapshot, answer);
  assert.equal(Object.hasOwn(snapshot, 'tagColors'), false);
  const { notes } = snapshot.contribution;
  assert.equal(notes.some(({ id }) => id === f.note.id), false);
  assert.deepEqual(notes.find(({ id }) => id === tagged.id), f.full().snapshot.contribution.notes.find(({ id }) => id === tagged.id));
});

/** Vraie liaison d’une page récente, tenue à jour par les seuls messages reçus. */
async function page(server, link, contributes) {
  const guest = await server.guest(link, { contributes });
  const live = await guest.live();
  const read = (extra = {}) => accepted(server.call(visitorBoardPath, { cookie: guest.cookie, headers: { ...guest.headers, 'X-Canevif-Visitor-Wide-Projection': '1', ...extra } }));
  let snapshot;
  let from = 0;
  const attest = async () => {
    snapshot = await read({ 'X-Canevif-Visit-Projection-Channel': live.ready.projectionChannel });
    from = live.frames.length;
    live.send({ type: 'projection-base', basis: snapshot.projectionBasis });
  };
  await attest();
  return { live, read, attest,
    async until(kind, revision = 0) {
      for (;;) {
        const frame = await live.next(({ type }) => type === 'projection-delta' || type === 'projection-refresh', from);
        from = live.frames.indexOf(frame, from) + 1;
        if (frame.type === 'projection-refresh') { assert.equal(kind, frame.type); return frame; }
        assert.ok(visitorProjectionDelta(frame));
        snapshot = applyVisitorProjection(snapshot, frame);
        assert.ok(snapshot);
        live.send({ type: 'projection-applied', ack: frame.ack });
        if (kind === frame.type && snapshot.revision >= revision) return frame;
      }
    },
    async same() {
      const { projectionBasis: _basis, ...held } = snapshot;
      assert.deepEqual(shown(held), shown(await read()));
    } };
}

test('a live page follows shapes and creations, and a curtain hides its content from readers only', { timeout: 20_000 }, async t => {
  const zone = make('frame', { x: 1000, w: 600, h: 400, text: 'Synthèse' });
  const secret = sticky(1040, 80, { text: 'Montant réservé', frameParentId: zone.id });
  const open = sticky(0, 0, { text: 'Contexte' });
  for (const contributes of [true, false]) {
    const { server, owner, boardId, link } = await visitorWorkshop(t, [zone, secret, open].map(object => ({ ...object })));
    let used = link;
    if (!contributes) {
      await accepted(server.call(`/api/boards/${boardId}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' }));
      used = await server.link(owner, boardId, 'read');
    }
    const member = await server.member(owner, boardId);
    const visit = await page(server, used, contributes);
    await member.write(open.id, { color: '#f5c8d3' });
    assert.equal((await visit.until('projection-delta')).wide, true);
    await visit.same();

    const cover = covers({ server, owner, boardId });
    await cover.pin(zone);
    await cover.turn('hide', zone);
    await visit.until('projection-refresh');
    await visit.attest();
    const covered = visit.live.frames.length;
    await member.write(secret.id, { color: '#f5c8d3' });
    await visit.until(contributes ? 'projection-delta' : 'projection-refresh');
    if (contributes) await visit.same();
    else assert.equal(JSON.stringify(visit.live.frames.slice(covered)).includes('Montant'), false);
  }
});

test('a private round and a facilitator lock leave the same page as a whole reading', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const principal = { kind: 'member', accountId: f.owner.id, accountPins: [f.owner.id], sessionHash: 'a'.repeat(64) };
  const settle = async () => {
    let { snapshot, basis } = f.full();
    f.write({ kind: 'update', objectId: f.note.id, patch: { color: '#f5c8d3' } });
    f.write({ kind: 'update', objectId: f.shape.id, patch: { fill: '#ddeeff' } });
    const answer = f.delta(basis);
    assert.equal(answer.kind, 'delta');
    snapshot = receive(snapshot, answer);
    assert.deepEqual(shown(snapshot), shown(f.full().snapshot));
    f.write({ kind: 'update', objectId: f.note.id, patch: { color: '#fff1a5' } });
    f.write({ kind: 'update', objectId: f.shape.id, patch: { fill: '#ffffff' } });
  };
  const before = f.full().basis;
  const { state } = f.store.privateWorkshop.change(f.board.id, f.owner.id, { action: 'start', anonymous: true, allowOthersToClose: false, allowSelfReveal: false }, principal);
  assert.deepEqual(f.delta(before), { kind: 'refresh' });
  await settle();
  f.store.privateWorkshop.change(f.board.id, f.owner.id, { action: 'close', roundId: state.round.id }, principal);
  await settle();

  const { draftScope, revision } = f.store.snapshot(f.board.id, f.owner.id);
  const lock = { draftScope, observedRevision: revision, objectIds: [f.linked.id] };
  const { basis, snapshot: held } = f.full();
  assert.ok(held.contribution.notes.some(({ id }) => id === f.linked.id));
  const { preview } = f.store.facilitatorLockBatch(f.board.id, f.owner.id, lock, principal, false);
  f.store.facilitatorLockBatch(f.board.id, f.owner.id, { ...lock, version: preview.version, mode: 'facilitator', requestId: randomUUID() }, principal, false);
  const locked = receive(held, f.delta(basis));
  assert.deepEqual(shown(locked), shown(f.full().snapshot));
  assert.equal(f.full().snapshot.contribution.notes.some(({ id }) => id === f.linked.id), false);
  await settle();
});

test('visitors read together get exactly what each would read alone, and nothing of another board, right or history', async t => {
  const f = await fixture(t);
  const { store, owner, board, note, link } = f;
  const enter = opened => ({ sessionHash: visitorSessionHash({ headers: { cookie: `__Host-canevif_visitor=${store.visitorLinks.redeem(opened.token, null).token}` } }), linkId: opened.link.id });
  const [writer, reader, left] = [enter(link), enter(link), enter(link)];
  // Un autre tableau, au même numéro de version, ouvert en lecture par le même propriétaire.
  const otherNote = make('sticky', { text: 'Ailleurs', color: '#fff1a5' });
  const other = store.importBoard(owner.id, 'Autre tableau', [otherNote], {}, undefined, { sessionHash: 'a'.repeat(64) });
  const elsewhere = enter(store.visitorLinks.create(other.id, owner.id, lifetime, null, 'read'));
  const { draftScope } = store.snapshot(other.id, owner.id);
  const base = visit => store.visitorLinks.projectionSnapshot(visit.sessionHash, visit.linkId, caps).basis;
  const visits = [writer, reader, left, elsewhere].map(visit => ({ ...visit, capabilities: caps, basis: base(visit) }));
  assert.equal(visits[0].basis.revision, visits[3].basis.revision);

  const scope = store.visitorLinks.liveStates([writer])[0].scope;
  const [, generation] = f.full().snapshot.contribution.edits.objects.find(([id]) => id === note.id);
  store.visitorLinks.writeNote(writer.sessionHash, writer.linkId, { id: randomUUID(), kind: 'edit', operations: [{ kind: 'update', objectId: note.id, createdRevision: generation, expected: { x: note.x }, patch: { x: 25 } }] }, scope);
  store.applyOperation(other.id, owner.id, { id: randomUUID(), kind: 'update', objectId: otherNote.id, patch: { x: 90 } }, draftScope);
  store.visitorLinks.leave(left.sessionHash);

  const together = store.visitorLinks.projectionDeltas(visits);
  assert.deepEqual(together, visits.map(({ sessionHash, linkId, capabilities, basis }) => store.visitorLinks.projectionDelta(sessionHash, linkId, capabilities, basis)));
  assert.deepEqual(together.map(({ kind }) => kind), ['delta', 'delta', 'ended', 'delta']);
  assert.ok(together[0].projection.editsHistory.undo, 'sa propre reprise');
  assert.equal(together[1].projection.editsHistory.undo, null, 'jamais celle d’une autre visite');
  assert.deepEqual(together[3].projection.objects.map(({ id }) => id), [otherNote.id]);
  assert.ok(!('editable' in together[3].projection), 'un lecteur n’apprend pas ce qui se modifie');

  // Ce qui change ensuite se relit : rien ne survit à la lecture d’ensemble.
  store.visitorLinks.revoke(board.id, owner.id, link.link.id);
  assert.deepEqual(store.visitorLinks.projectionDeltas(visits).map(({ kind }) => kind), ['ended', 'ended', 'ended', 'delta']);
});
