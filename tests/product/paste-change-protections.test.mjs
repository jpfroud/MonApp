import { textHash, writeTableExtras } from '../../server/table-extras.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { temporaryDatabase } from './support.mjs';

const hour = 60 * 60 * 1000;
const note = text => ({ id: randomUUID(), type: 'sticky', text, x: 0, y: 0, w: 160, h: 160 });
const cells = serializeTableText([['Sujet', 'Ordre'], ['Alpha', '2']]);
const grid = () => ({ id: randomUUID(), type: 'table', text: cells, x: 0, y: 0, w: 360, h: 88 });

async function fixture(t) {
  const database = await temporaryDatabase();
  const store = createStore(database.path, undefined, undefined, undefined, { visitorLinksEnabled: true, visitorContributionEnabled: true });
  t.after(async () => { store.close(); await database.close(); });
  const owner = store.createUser('Membre de recette', 'owner@example.test', 'fixture-unused');
  const sessionHash = `fixture-session-${randomUUID()}`;
  store.replaceSession(null, sessionHash, owner.id, Date.now(), Date.now() + hour);
  const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
  const writer = { user: owner, sessionHash, principal };
  const board = (...objects) => store.importBoard(owner.id, 'Collage de recette', objects).id;
  const snapshot = id => store.snapshot(id, owner.id);
  const write = (id, operation) => store.applyOperation(id, owner.id, { id: randomUUID(), ...operation }, snapshot(id).draftScope);
  /** Remplace un objet collé par un paragraphe, comme « Changer le collage ». */
  function change(id, objectId, actor = writer) {
    const { revision, draftScope } = snapshot(id);
    const paragraph = { id: randomUUID(), type: 'text', text: 'Une', x: 0, y: 0, w: 320, h: 36 };
    const operations = [{ id: randomUUID(), kind: 'delete', objectId }, { id: randomUUID(), kind: 'create', object: paragraph }];
    return store.applyPasteChange(id, actor.user.id, { operations, observedRevision: revision }, randomUUID(), draftScope, actor.sessionHash, actor.principal);
  }
  function refused(id, objectId) {
    const before = snapshot(id);
    assert.throws(() => change(id, objectId), { status: 409, code: 'paste_form_changed' });
    assert.deepEqual(snapshot(id).objects, before.objects, 'rien n’est remplacé');
  }
  return { store, owner, principal, sessionHash, board, change, refused, snapshot, write };
}

test('a paste is changed only by someone who can edit the board, even with the right scope', async t => {
  const { store, owner, board, change, snapshot } = await fixture(t);
  const pasted = note('Une');
  const id = board(pasted);
  const actors = ['viewer', undefined].map((role, index) => {
    const user = store.createUser(`Membre ${index}`, `membre-${index}@example.test`, 'fixture-unused');
    const sessionHash = `fixture-session-${randomUUID()}`;
    store.replaceSession(null, sessionHash, user.id, Date.now(), Date.now() + hour);
    if (role) store.grant(id, owner.id, user.email, role);
    return { user, sessionHash, principal: { kind: 'member', accountId: user.id, sessionHash, accountPins: [user.id] } };
  });
  const before = snapshot(id);
  assert.throws(() => change(id, pasted.id, actors[0]), { status: 403, code: 'forbidden' });
  assert.throws(() => change(id, pasted.id, actors[1]), { status: 404, code: 'board_not_found' });
  assert.deepEqual(snapshot(id).objects, before.objects);
  assert.ok(change(id, pasted.id));
});

test('a guest’s comment keeps the pasted object it was written on', async t => {
  const { store, owner, board, change, refused } = await fixture(t);
  const [commented, bare] = [note('Commenté'), note('Intact')];
  const id = board(commented, bare);
  const { token, link } = store.visitorLinks.create(id, owner.id, hour, null, 'contribute', { noteComments: true });
  const guest = visitorSessionHash({ headers: { cookie: `__Host-canevif_visitor=${store.visitorLinks.redeem(token, null).token}` } });
  const [{ scope }] = store.visitorLinks.liveStates([{ sessionHash: guest, linkId: link.id }]);
  const { createdRevision } = store.visitorLinks.snapshot(guest, null, link.id).contribution.notes.find(target => target.id === commented.id);
  store.visitorLinks.writeComment(guest, link.id, scope, { id: randomUUID(), objectId: commented.id, expectedCreatedRevision: createdRevision, text: 'À garder' });
  refused(id, commented.id);
  assert.ok(change(id, bare.id));
});

test('a synced copy on another board keeps its original, until that copy is gone', async t => {
  const { store, owner, principal, board, change, refused, snapshot, write } = await fixture(t);
  const original = note('Suivi ailleurs');
  const [source, target] = [board(original), board(note('Repère'))];
  const { copyId } = store.syncedCopies.create(target, owner.id, { id: randomUUID(), sourceBoardId: source, sourceObjectId: original.id,
    draftScope: snapshot(target).draftScope, x: 320, y: 240 }, principal);
  refused(source, original.id);
  write(target, { kind: 'delete', objectId: copyId });
  assert.ok(change(source, original.id));
});

test('a step of the presentation plan keeps its object, until the step is removed', async t => {
  const { store, owner, principal, board, change, refused, snapshot } = await fixture(t);
  const step = note('À présenter');
  const id = board(step);
  function plan(action) {
    const { revision, draftScope } = snapshot(id);
    const { version } = store.presentationOutline.read(id, owner.id, principal, false);
    store.presentationOutline.set(id, owner.id, { action, objectId: step.id, observedRevision: revision, expectedVersion: version, draftScope }, principal, false);
  }
  plan('add');
  refused(id, step.id);
  plan('remove');
  assert.ok(change(id, step.id));
});

test('a pasted grid stops being replaceable once a column is typed or a cell formatted', async t => {
  const { store, owner, principal, sessionHash, board, change, refused, snapshot, write } = await fixture(t);
  const [plain, typed, formatted] = [grid(), grid(), grid()];
  const id = board(plain, typed, formatted);
  assert.ok(change(id, plain.id));
  const fields = ['text', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
  const type = object => write(id, { kind: 'update', objectId: object.id, expectedText: object.text,
    expectedTableFields: store.readTableFields(id, owner.id, object.id, principal), patch: { text: object.text, tableFields: fields } });
  type(typed);
  refused(id, typed.id);

  const rowIds = [randomUUID()];
  write(id, { kind: 'update', objectId: formatted.id, expectedText: cells, expectedTableFields: store.readTableFields(id, owner.id, formatted.id, principal),
    patch: { text: cells, tableFields: fields, tableRowLayout: { ids: rowIds, edges: [] } } });
  const { revision, draftScope } = snapshot(id);
  const textFormat = { version: 1, label: { basis: 'Alpha', runs: [{ start: 0, end: 5, bold: true }] } };
  store.applyRichCell(id, owner.id, { id: randomUUID(), objectId: formatted.id, observedRevision: revision,
    expectedTableFields: store.readTableFields(id, owner.id, formatted.id, principal), rowId: rowIds[0], columnId: fields[0].id,
    expectedText: 'Alpha', expectedTextFormat: null, text: 'Alpha', textFormat }, draftScope, sessionHash, principal);
  refused(id, formatted.id);
});

test('l’éditeur des propriétés n’efface pas un mot en forme rangé avec le tableau : il se refuse', async t => {
  const { store, owner, principal, sessionHash, board, snapshot, write } = await fixture(t);
  const value = 'Voir le guide', points = writeTableExtras({ w: [[1, 0, textHash(value), [[8, 13, 3, '', 'https://exemple.fr/']]]] });
  const table = { id: randomUUID(), type: 'table', x: 0, y: 0, w: 400, h: 200, text: serializeTableText([['A'], [value]]), points };
  const id = board(table), fields = [{ id: randomUUID(), kind: 'text' }], rowIds = [randomUUID()];
  write(id, { kind: 'update', objectId: table.id, expectedText: table.text, expectedTableFields: store.readTableFields(id, owner.id, table.id, principal),
    patch: { text: table.text, tableFields: fields, tableRowLayout: { ids: rowIds, edges: [] } } });
  const edit = text => {
    const { revision, draftScope } = snapshot(id);
    return store.applyRichCell(id, owner.id, { id: randomUUID(), objectId: table.id, observedRevision: revision, expectedTableFields: store.readTableFields(id, owner.id, table.id, principal),
      rowId: rowIds[0], columnId: fields[0].id, expectedText: value, expectedTextFormat: null, text, textFormat: { version: 1, label: { basis: text, runs: [{ start: 0, end: 4, bold: true }] } } }, draftScope, sessionHash, principal);
  };
  for (const text of ['Voir vite le guide', value]) assert.throws(() => edit(text), { code: 'rich_cell_unavailable' });
  const now = snapshot(id).objects.find(object => object.id === table.id);
  assert.deepEqual([now.text, now.points], [table.text, points]);
});

test('a linked copy names the boards it comes from, among those this person still reads', async t => {
  const { store, owner, principal, board, snapshot } = await fixture(t);
  const originals = [note('Première source'), note('Seconde source')];
  const [first, second, target] = [board(originals[0]), board(originals[1]), board(note('Repère'))];
  for (const [index, sourceBoardId] of [first, second].entries()) {
    store.syncedCopies.create(target, owner.id, { id: randomUUID(), sourceBoardId, sourceObjectId: originals[index].id, draftScope: snapshot(target).draftScope, x: 320, y: 240 * index }, principal);
  }
  assert.deepEqual(new Set(store.syncedCopies.readableSources(target, owner.id, principal)), new Set([first, second]));
  const reader = store.createUser('Lecture', 'reader@example.test', 'fixture-unused');
  store.grant(first, owner.id, reader.email, 'viewer');
  assert.deepEqual(store.syncedCopies.readableSources(target, reader.id, { ...principal, accountId: reader.id }), [first]);
});
