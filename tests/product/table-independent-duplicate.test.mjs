import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { deletedObjectRecoveryWindowMs } from '../../server/deleted-objects.mjs';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { operationInput } from '../../server/validation.mjs';
import { organizationSsoPolicySchema, organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-policy.mjs';
import { temporaryDatabase } from './support.mjs';

const text = serializeTableText([['Projet', 'Coût', 'Total'], ['Alpha', '2', '4'], ['Beta', '3', '6']]);
const fields = ['text', 'decimal', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
fields[2].formula = [{ fieldId: fields[1].id }, '*', { constant: '2' }];
const rowIds = [randomUUID(), randomUUID()];
const rowLayout = { ids: rowIds, edges: [rowIds] };
const format = (basis, color) => ({ version: 1, label: { basis, list: [{ start: 0, depth: 1, kind: 'ordered' }],
  runs: [{ start: 0, end: basis.length, color, link: 'https://links.example.test/grille' }] } });
const alpha = format('Alpha', '#432190');

async function fixture(t, now = Date.now) {
  const database = await temporaryDatabase();
  let store = createStore(database.path, {}, {}, { now });
  t.after(async () => { try { store.close(); } finally { await database.close(); } });
  function member(name) {
    const user = store.createUser(name, `${randomUUID()}@example.test`, 'fixture-inutilisable');
    const sessionHash = randomUUID();
    const time = Date.now();
    store.replaceSession(null, sessionHash, user.id, time, time + 60_000);
    return { user, principal: { kind: 'member', accountId: user.id, accountPins: [user.id], sessionHash } };
  }
  const owner = member('Lou propriétaire');
  const editor = member('Célia éditrice');
  const viewer = member('Jo lecteur');
  const board = store.createBoard(owner.user.id, 'Grilles indépendantes');
  store.grant(board.id, owner.user.id, editor.user.email, 'editor');
  store.grant(board.id, owner.user.id, viewer.user.email, 'viewer');
  const scope = store.snapshot(board.id, owner.user.id).draftScope;
  const source = { id: randomUUID(), type: 'table', x: -40, y: 30, w: 400, h: 220, text };
  const apply = operation => store.applyOperation(board.id, owner.user.id, operationInput({ id: randomUUID(), ...operation }), scope);
  const readFields = objectId => store.readTableFields(board.id, owner.user.id, objectId, owner.principal);
  const snapshot = () => store.snapshot(board.id, owner.user.id);
  const archive = () => store.nativeArchiveScene(board.id, owner.user.id, owner.principal, 3, { links: true, cellFormats: true });
  const archiveWithoutCellFormats = () => store.nativeArchiveScene(board.id, owner.user.id, owner.principal, 3, { links: true });
  const generation = apply({ kind: 'create', object: source }).revision;
  const initialized = apply({ kind: 'update', objectId: source.id, expectedText: text, expectedTableFields: readFields(source.id),
    patch: { text, tableFields: fields, tableRowLayout: rowLayout } });
  function edit(objectId, observedRevision, expectedTextFormat, textFormat, after = 'Alpha') {
    return store.applyRichCell(board.id, owner.user.id, { id: randomUUID(), objectId, observedRevision,
      expectedTableFields: readFields(objectId), rowId: rowIds[0], columnId: fields[0].id,
      expectedText: 'Alpha', expectedTextFormat, text: after, textFormat }, scope, owner.principal.sessionHash, owner.principal,
    { cellLists: true, cellLinks: true });
  }
  const formatted = edit(source.id, initialized.revision, null, alpha);
  const command = () => ({ id: randomUUID(), action: 'copy', draftScope: scope, sourceId: source.id,
    sourceGeneration: generation, observedRevision: snapshot().revision, objectId: randomUUID() });
  const history = (action, previousId) => ({ id: randomUUID(), action, draftScope: scope, previousId });
  const change = (input, actor = owner) => store.changeIndependentTableCopy(board.id, actor.user.id, input, actor.principal);
  const changeGroup = (input, actor = owner) => store.changeIndependentTableCopyGroup(board.id, actor.user.id, input, actor.principal);
  function groupCommand(sources) {
    return { id: randomUUID(), draftScope: scope, action: 'copy', observedRevision: snapshot().revision,
      items: sources.map(source => ({ sourceId: source.id, sourceGeneration: readFields(source.id).generation, objectId: randomUUID() })) };
  }
  function addTable({ typed = true, ...changes } = {}) {
    const table = { ...source, id: randomUUID(), x: 450, y: 120, ...changes };
    apply({ kind: 'create', object: table });
    if (typed) apply({ kind: 'update', objectId: table.id, expectedText: table.text, expectedTableFields: readFields(table.id),
      patch: { text: table.text, tableFields: fields, tableRowLayout: rowLayout } });
    return table;
  }
  const comment = objectId => store.createComment(board.id, editor.user.id,
    { objectId, parentId: null, text: 'Commentaire concurrent' }, editor.principal);
  const setBounds = bounds => store.boardCanvasBounds.update(board.id, owner.user.id, { bounds, expectedVersion: 0, draftScope: scope }, owner.principal);
  return { database, owner, viewer, source, formatted, apply, edit, comment, command, history, change, changeGroup, groupCommand, addTable,
    snapshot, readFields, archive, archiveWithoutCellFormats, setBounds,
    prune() { store.pruneDeletedObjects(); },
    restart(factory = createStore) { store.close(); store = factory(database.path, {}, {}, { now }); } };
}

const predecessor = process.env.CANEVIF_TABLE_COPY_PREVIOUS_STORE;
test('a received grid copy and its exact restoration survive a real previous store', { skip: !predecessor }, async t => {
  const f = await fixture(t);
  const { createStore: previous } = await import(pathToFileURL(resolve(predecessor)).href);
  const copy = f.command();
  const result = f.change(copy);
  const copiedObject = { ...f.source, id: copy.objectId, x: f.source.x + f.source.w + 24, y: f.source.y, locked: false };
  assert.deepEqual(result.receipt, { id: copy.id, action: 'copy', objectId: copy.objectId, generation: 4, revision: 4 });
  assert.deepEqual(result.commit.op.object, copiedObject);
  assert.deepEqual(result.commit.tableFields, { generation: 4, fields, rowLayout });
  assert.deepEqual(result.tableTextFormat, f.formatted.tableTextFormat);
  assert.deepEqual(f.change(copy), { receipt: result.receipt });
  assert.throws(() => f.change({ ...copy, objectId: randomUUID() }), { code: 'table_copy_changed' });
  assert.equal(f.snapshot().revision, 4);

  f.restart(previous);
  assert.deepEqual(f.snapshot().objects, [f.source, copiedObject]);
  assert.deepEqual(f.readFields(copy.objectId), { generation: 4, fields, rowLayout });
  assert.deepEqual(f.archive().tableTextFormats.find(({ objectId }) => objectId === copy.objectId)?.format, result.tableTextFormat);
  assert.throws(() => f.apply({ kind: 'delete', objectId: copy.objectId }), { code: 'rich_cell_edit_required' });
  f.edit(f.source.id, 4, alpha, null, 'Après');

  f.restart();
  const undo = f.history('undo', copy.id);
  assert.deepEqual(f.change(undo).receipt, { id: undo.id, action: 'undo', objectId: copy.objectId, generation: 4, revision: 6 });
  assert.equal(f.snapshot().objects.length, 1);
  assert.equal(f.archiveWithoutCellFormats().objects.length, 1);
  f.restart(previous);
  assert.equal(f.archive().tableTextFormats.some(({ objectId }) => objectId === copy.objectId), false);
  assert.throws(() => f.readFields(copy.objectId), { code: 'table_not_found' });

  f.restart();
  const redo = f.history('redo', undo.id);
  const restored = f.change(redo);
  assert.deepEqual(restored.receipt, { id: redo.id, action: 'redo', objectId: copy.objectId, generation: 7, revision: 7 });
  assert.deepEqual(restored.commit.op.object, copiedObject);
  assert.deepEqual(f.readFields(copy.objectId), { generation: 7, fields, rowLayout });
  assert.deepEqual(f.change(redo), { receipt: restored.receipt });
  assert.throws(() => f.change(f.history('redo', undo.id)), { code: 'table_copy_changed' });
  assert.deepEqual(f.archive().tableTextFormats.find(({ objectId }) => objectId === copy.objectId)?.format, result.tableTextFormat);
  assert.notEqual(f.snapshot().objects[0].text, copiedObject.text);
  assert.equal(f.snapshot().revision, 7);
});

test('grid copy rejects obsolete observations and history never removes edited or referenced cells', async t => {
  const f = await fixture(t);
  const stale = f.command();
  const recolored = format('Alpha', '#112233');
  const changed = f.edit(f.source.id, stale.observedRevision, alpha, recolored);
  assert.equal(changed.op.patch.text, undefined);
  assert.throws(() => f.change(stale), { code: 'table_copy_changed' });
  assert.throws(() => f.change(f.command(), f.viewer), { code: 'forbidden' });
  assert.throws(() => f.change(f.command(), { ...f.owner, principal: { ...f.owner.principal, accountPins: [] } }), { code: 'table_copy_account_changed' });
  assert.throws(() => f.change({ ...f.command(), draftScope: randomUUID() }), { code: 'write_scope_changed' });
  f.apply({ kind: 'update', objectId: f.source.id, patch: { locked: true } });
  const locked = f.snapshot();
  assert.throws(() => f.change(f.command()), { code: 'table_copy_changed' });
  assert.deepEqual(f.snapshot(), locked);
  f.apply({ kind: 'update', objectId: f.source.id, patch: { locked: false } });
  const valid = f.command();
  assert.equal(f.snapshot().objects.length, 1);
  f.change(valid);
  const unaltered = f.snapshot().revision;
  const out = f.edit(valid.objectId, unaltered, recolored, alpha);
  f.edit(valid.objectId, out.revision, alpha, recolored);
  assert.throws(() => f.change(f.history('undo', valid.id)), { code: 'table_copy_changed' });

  const referenced = f.command();
  f.change(referenced);
  f.comment(referenced.objectId);
  const afterComment = f.snapshot();
  assert.throws(() => f.change(f.history('undo', referenced.id)), { code: 'table_copy_changed' });
  assert.deepEqual(f.snapshot(), afterComment);
  f.setBounds({ width: 320, height: 320 });
  const bounded = f.snapshot();
  assert.throws(() => f.change(f.command()), { code: 'table_copy_changed' });
  assert.deepEqual(f.snapshot(), bounded);
});

test('a copy whose own edits are all undone can still be withdrawn, never a copy that differs or changed since the page last looked', async t => {
  const f = await fixture(t);
  const copied = () => { const command = f.command(); f.change(command); return command; };
  const seen = copy => ({ ...f.history('undo', copy.id), observedRevision: f.snapshot().revision });
  const update = (objectId, patch) => f.apply({ kind: 'update', objectId, patch });
  const styled = copied();
  const { stroke = '#d7d9e9', x } = f.snapshot().objects.find(({ id }) => id === styled.objectId);
  update(styled.objectId, { stroke: '#075957' });
  update(styled.objectId, { x: x + 33.3 });
  assert.throws(() => f.change(seen(styled)), { code: 'table_copy_changed' });
  update(styled.objectId, { x });
  update(styled.objectId, { stroke });
  assert.throws(() => f.change(f.history('undo', styled.id)), { code: 'table_copy_changed' });
  assert.throws(() => f.change({ ...f.history('undo', styled.id), observedRevision: f.snapshot().revision - 1 }), { code: 'table_copy_changed' });
  assert.throws(() => f.change({ ...f.history('undo', styled.id), observedRevision: 1 }), { code: 'table_copy_changed' });
  f.change(seen(styled));
  assert.equal(f.snapshot().objects.some(({ id }) => id === styled.objectId), false);
});

test('a failed rich-cell write rolls back the copy, the typed fields and the command receipt', async t => {
  const f = await fixture(t);
  const sql = new DatabaseSync(f.database.path);
  const copy = f.command();
  const original = f.archive();
  try {
    sql.exec(`CREATE TRIGGER fail_copy_cell BEFORE INSERT ON board_rich_table_cells
      BEGIN SELECT RAISE(ABORT, 'echec_synthetique_cellule'); END`);
    assert.throws(() => f.change(copy), { message: 'echec_synthetique_cellule' });
    assert.deepEqual(f.archive(), original);
    assert.throws(() => f.readFields(copy.objectId), { code: 'table_not_found' });
    sql.exec('DROP TRIGGER fail_copy_cell');
    const confirmed = f.change(copy);
    assert.equal(confirmed.receipt.revision, original.revision + 1);
    assert.deepEqual(f.change(copy), { receipt: confirmed.receipt });
  } finally { sql.close(); }
});

test('an expired undo releases the copied sidecars and retains the replay receipt', async t => {
  let now = Date.now();
  const f = await fixture(t, () => now);
  const copy = f.command();
  f.change(copy);
  const undo = f.history('undo', copy.id);
  const { receipt } = f.change(undo);
  const revision = f.snapshot().revision;
  now += deletedObjectRecoveryWindowMs;
  assert.throws(() => f.change(f.history('redo', undo.id)), { code: 'table_copy_expired' });
  f.prune();
  const sql = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    for (const table of ['board_table_fields', 'board_rich_table_cells', 'board_table_copy_recovery']) {
      assert.equal(sql.prepare(`SELECT 1 FROM ${table} WHERE object_id = ?`).get(copy.objectId), undefined);
    }
  } finally { sql.close(); }
  assert.equal(f.snapshot().revision, revision);
  assert.deepEqual(f.change(undo), { receipt });
});

test('a group copies two autonomous grids and their independently typed and rich cell states as one reversible receipt', async t => {
  const f = await fixture(t);
  const other = f.addTable();
  const before = f.archive();
  const command = f.groupCommand([f.source, other]);
  const copied = f.changeGroup(command);
  const objects = command.items.map((item, index) => ({ objectId: item.objectId, generation: before.revision + index + 1, revision: before.revision + index + 1 }));
  assert.deepEqual(copied.receipt, { id: command.id, action: 'copy', objects, revision: before.revision + 2 });
  assert.equal(copied.commits.length, 2);
  // À droite du dernier tableau, à 24 px ; l’écart entre les deux ne change pas.
  const across = other.x + other.w - f.source.x + 24;
  for (const [index, item] of copied.commits.entries()) {
    const source = [f.source, other][index], objectId = objects[index].objectId;
    assert.deepEqual(item.commit.op.object, { ...source, id: objectId, x: source.x + across, y: source.y, locked: false });
    assert.deepEqual(f.readFields(objectId), { generation: objects[index].generation, fields, rowLayout });
  }
  assert.deepEqual(copied.commits[0].tableTextFormat, f.formatted.tableTextFormat);
  assert.equal(copied.commits[1].tableTextFormat, undefined);
  const staged = f.archive();
  assert.equal(staged.revision, before.revision + 2);
  assert.deepEqual(f.changeGroup(command), { receipt: copied.receipt, commits: [] });
  assert.throws(() => f.changeGroup({ ...command, items: command.items.toReversed() }), { code: 'table_copy_changed' });
  assert.deepEqual(f.archive(), staged);
  const undo = f.history('undo', command.id);
  const removed = f.changeGroup(undo);
  assert.deepEqual(removed.receipt.objects, objects.map((item, index) => ({ ...item, revision: staged.revision + index + 1 })));
  assert.deepEqual(f.snapshot().objects, before.objects);
  assert.deepEqual(f.changeGroup(undo), { receipt: removed.receipt, commits: [] });
  assert.throws(() => f.changeGroup(f.history('undo', command.id)), { code: 'table_copy_changed' });
  const redo = f.history('redo', undo.id);
  const restored = f.changeGroup(redo);
  assert.deepEqual(restored.receipt.objects, objects.map((item, index) => ({
    objectId: item.objectId, generation: staged.revision + 3 + index, revision: staged.revision + 3 + index,
  })));
  assert.deepEqual(f.snapshot().objects, staged.objects);
  assert.deepEqual(f.archive().tableTextFormats, staged.tableTextFormats);
  assert.deepEqual(f.changeGroup(redo), { receipt: restored.receipt, commits: [] });
  assert.throws(() => f.changeGroup(f.history('redo', undo.id)), { code: 'table_copy_changed' });
  // Neither a single receipt nor a group member identifier can be repackaged.
  const single = f.command();
  f.change(single);
  assert.throws(() => f.changeGroup(f.history('undo', single.id)), { code: 'table_copy_changed' });
  assert.throws(() => f.change(f.history('undo', restored.commits[0].commit.op.id)), { code: 'table_copy_changed' });
});

test('an invalid source, a sidecar failure or a concurrent change on one clone rolls back the complete group', async t => {
  const f = await fixture(t);
  const second = f.addTable({ locked: true, typed: false });
  const locked = f.archive();
  const command = f.groupCommand([f.source, second]);
  assert.throws(() => f.changeGroup(command), { code: 'table_copy_changed' });
  assert.deepEqual(f.archive(), locked);
  assert.throws(() => f.changeGroup(command, f.viewer), { code: 'forbidden' });
  assert.throws(() => f.changeGroup(command, { ...f.owner, principal: { ...f.owner.principal, accountPins: [] } }), { code: 'table_copy_account_changed' });
  assert.throws(() => f.changeGroup({ ...command, draftScope: randomUUID() }), { code: 'write_scope_changed' });
  assert.throws(() => f.changeGroup({ ...command, items: [command.items[0], command.items[0]] }), { code: 'invalid_request' });
  assert.throws(() => f.changeGroup({ ...command, items: [command.items[0]] }), { code: 'invalid_request' });
  assert.throws(() => f.changeGroup({ ...command, items: Array.from({ length: 17 }, () => command.items[0]) }), { code: 'invalid_request' });
  assert.throws(() => f.changeGroup({ ...command, items: [{ ...command.items[0], unsolicited: true }, command.items[1]] }), { code: 'invalid_request' });
  f.apply({ kind: 'update', objectId: second.id, patch: { locked: false } });
  const eligible = f.archive();
  const valid = f.groupCommand([second, f.source]);
  const db = new DatabaseSync(f.database.path);
  try {
    db.exec(`CREATE TRIGGER fail_group_cell BEFORE INSERT ON board_rich_table_cells
      BEGIN SELECT RAISE(ABORT, 'echec_synthetique_lot'); END`);
    assert.throws(() => f.changeGroup(valid), { message: 'echec_synthetique_lot' });
    assert.deepEqual(f.archive(), eligible);
    for (const { objectId } of valid.items) assert.throws(() => f.readFields(objectId), { code: 'table_not_found' });
    db.exec('DROP TRIGGER fail_group_cell');
  } finally { db.close(); }
  const result = f.changeGroup(valid);
  assert.equal(result.receipt.revision, eligible.revision + 2);
  f.apply({ kind: 'update', objectId: valid.items[1].objectId, patch: { x: 99 } });
  const changed = f.archive();
  assert.throws(() => f.changeGroup(f.history('undo', valid.id)), { code: 'table_copy_changed' });
  assert.deepEqual(f.archive(), changed);
  assert.deepEqual(f.changeGroup(valid), { receipt: result.receipt, commits: [] });
});

test('group receipts prevent older single-copy history from removing or restoring any member', { skip: !predecessor }, async t => {
  const f = await fixture(t);
  const { createStore: previous } = await import(pathToFileURL(resolve(predecessor)).href);
  const second = f.addTable({ typed: false });
  const command = f.groupCommand([f.source, second]);
  const copied = f.changeGroup(command);
  const staged = f.archive();
  f.restart(previous);
  assert.deepEqual(f.archive(), staged);
  for (const { commit } of copied.commits) {
    assert.throws(() => f.change(f.history('undo', commit.op.id)), { code: 'table_copy_changed' });
  }
  // Historical single-copy commands are still recognized and reversible.
  const ordinary = f.command();
  const single = f.change(ordinary);
  assert.equal(single.receipt.objectId, ordinary.objectId);
  f.change(f.history('undo', ordinary.id));
  f.restart();
  assert.deepEqual(f.changeGroup(command), { receipt: copied.receipt, commits: [] });
  const undo = f.history('undo', command.id), removed = f.changeGroup(undo);
  f.restart(previous);
  for (const { commit } of removed.commits) {
    assert.throws(() => f.change(f.history('redo', commit.op.id)), { code: 'table_copy_changed' });
  }
  assert.equal(f.snapshot().objects.length, 2);
  f.restart();
  const redo = f.history('redo', undo.id), restored = f.changeGroup(redo);
  assert.deepEqual(restored.receipt.objects.map(object => object.objectId), copied.receipt.objects.map(object => object.objectId));
  const result = f.archive();
  f.restart(previous);
  assert.deepEqual(f.archive(), result);
  assert.deepEqual(result.tableTextFormats, staged.tableTextFormats);
});

test('one missing recovery or receipt never permits a partial group restore or replay', async t => {
  const f = await fixture(t);
  const second = f.addTable();
  const copy = f.groupCommand([f.source, second]);
  const created = f.changeGroup(copy);
  const undo = f.history('undo', copy.id);
  const removed = f.changeGroup(undo);
  const before = f.archive();
  const db = new DatabaseSync(f.database.path);
  try {
    // A previous retention pass may leave only some members' recoveries.
    db.prepare('DELETE FROM board_table_copy_recovery WHERE object_id = ?').run(copy.items[1].objectId);
    assert.throws(() => f.changeGroup(f.history('redo', undo.id)), { code: 'table_copy_expired' });
    assert.deepEqual(f.archive(), before);
    for (const { objectId } of copy.items) assert.throws(() => f.readFields(objectId), { code: 'table_not_found' });
    assert.deepEqual(f.changeGroup(undo), { receipt: removed.receipt, commits: [] });
    // A broken group journal is never interpreted as an incomplete upload.
    db.prepare('DELETE FROM board_operations WHERE operation_id = ?').run(created.commits[1].commit.op.id);
    assert.throws(() => f.changeGroup(copy), { code: 'table_copy_changed' });
    assert.deepEqual(f.archive(), before);
  } finally { db.close(); }
});

test('the 16-grid cohort preserves every member through one confirmed undo and redo', async t => {
  const f = await fixture(t);
  const sources = [f.source, ...Array.from({ length: 15 }, (_, index) => f.addTable({ typed: false, x: 450 + index * 30 }))];
  const command = f.groupCommand(sources);
  const before = f.snapshot(), created = f.changeGroup(command);
  assert.equal(created.receipt.objects.length, 16);
  assert.equal(created.receipt.revision, before.revision + 16);
  const undo = f.history('undo', command.id);
  const removed = f.changeGroup(undo);
  assert.equal(removed.receipt.revision, before.revision + 32);
  assert.deepEqual(f.snapshot().objects, before.objects);
  const redo = f.history('redo', undo.id);
  const restored = f.changeGroup(redo);
  assert.equal(restored.receipt.revision, before.revision + 48);
  assert.deepEqual(restored.receipt.objects.map(object => object.objectId), created.receipt.objects.map(object => object.objectId));
  assert.deepEqual(f.changeGroup(redo), { receipt: restored.receipt, commits: [] });
  assert.equal(f.snapshot().objects.length, 32);
});

test('a grouped grid receipt rechecks the verified SSO principal even on an exact replay', async t => {
  const database = await temporaryDatabase();
  t.after(database.close);
  const created = Math.floor(Date.now() / 1000) * 1000, expires = created + 600_000;
  const originalHash = '1'.repeat(64), sessionHash = '2'.repeat(64);
  const issuer = 'https://identity.example.test/oidc', subject = 'fixture-owner';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  let owner, board, organization, now = created;
  const grids = [0, 420].map(x => ({ id: randomUUID(), type: 'table', x, y: 0, w: 360, h: 220, text }));
  const bootstrap = createStore(database.path);
  try {
    owner = bootstrap.createUser('Propriétaire de recette', 'gestionnaire-grille@example.test', 'fixture-unused');
    organization = bootstrap.organizations.create(owner.id, 'Organisation de recette');
    const space = bootstrap.organizations.createSpace(organization.id, owner.id, 'Espace de recette');
    board = bootstrap.importBoard(owner.id, 'Grilles protégées', grids, {
      placement: { organizationId: organization.id, spaceId: space.id }, auditType: 'board.created',
    });
    bootstrap.replaceSession(null, originalHash, owner.id, created, expires, 'password');
  } finally { bootstrap.close(); }
  const sql = new DatabaseSync(database.path);
  try {
    sql.exec(organizationSsoPolicySchema);
    sql.prepare(`INSERT INTO organization_sso_policies
      (organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds) VALUES (?,1,?,?,?,120)`)
      .run(organization.id, issuer, profile.fingerprint, created / 1000);
    sql.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
      .run(issuer, subject, owner.id, new Date(created).toISOString());
  } finally { sql.close(); }
  const store = createStore(database.path, undefined, undefined, undefined, {
    organizationSsoProfile: profile, organizationSsoRuntime: true, organizationSsoNow: () => now,
  });
  try {
    assert.ok(store.replaceVerifiedOidcSession(originalHash, sessionHash, owner.id, created, expires, {
      issuer, authTime: created / 1000, verifiedAt: created, profileFingerprint: profile.fingerprint,
      subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject),
    }));
    const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
    const snapshot = store.liveAdmission(board.id, principal).snapshot;
    const command = { id: randomUUID(), action: 'copy', draftScope: snapshot.draftScope, observedRevision: snapshot.revision,
      items: grids.map(grid => ({ sourceId: grid.id, objectId: randomUUID(), sourceGeneration: store.readTableFields(board.id, owner.id, grid.id, principal).generation })) };
    assert.ok(command.items.every(item => item.sourceGeneration < 0), 'Imported grids retain their earlier negative creation generations');
    const change = (input, actor = principal) => store.changeIndependentTableCopyGroup(board.id, owner.id, input, actor);
    assert.throws(() => change(command, { ...principal, sessionHash: originalHash }), { code: 'unauthorized' });
    const result = change(command);
    assert.equal(result.receipt.revision, snapshot.revision + 2);
    assert.deepEqual(change(command), { receipt: result.receipt, commits: [] });
    now += 121_000;
    assert.throws(() => change(command), { code: 'organization_sso_required' });
    assert.throws(() => change({ id: randomUUID(), draftScope: snapshot.draftScope, action: 'undo', previousId: command.id }), { code: 'organization_sso_required' });
    now = created;
    assert.equal(store.liveAdmission(board.id, principal).snapshot.revision, result.receipt.revision);
  } finally { store.close(); }
});
