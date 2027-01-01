import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { archiveRecoveryWindow, boardArchiveSchema } from '../../server/board-archive.mjs';
import { boardClassificationSchema, createBoardClassification } from '../../server/board-classification.mjs';
import { organizationSchema } from '../../server/organizations.mjs';

const label = (id, name, color = 'neutral') => ({ id, name, color, description: '', guidelineUrl: null });
const publicLabel = label('public', 'Public', 'teal');
const internal = label('interne', 'Interne', 'blue');
const secret = label('restreint_1', 'Restreint', 'red');
const catalog = { labels: [publicLabel, internal, secret], defaultId: internal.id };
const restrictedFloor = { ...internal, restrictReplication: true };
const floorCatalog = { labels: [publicLabel, restrictedFloor, { ...secret, restrictReplication: false }], defaultId: restrictedFloor.id };

function fixture(t, path = ':memory:', options = {}) {
  const archivedAt = Date.UTC(2026, 3, 1);
  let archiveTime = archivedAt;
  const db = new DatabaseSync(path);
  t.after(() => { if (db.isOpen) db.close(); });
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE boards (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL DEFAULT 'owner', updated_at TEXT,
      archived INTEGER NOT NULL DEFAULT 0) STRICT;
    ${organizationSchema}
    INSERT INTO users VALUES ('owner');
    INSERT INTO organizations VALUES ('org-a', 'Organisation A'), ('org-b', 'Organisation B');
    CREATE TABLE board_members (board_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (board_id, user_id)) STRICT;
    INSERT INTO boards (id) VALUES ('legacy'), ('new'), ('copy'), ('copy-none'), ('personal'), ('foreign'), ('archived');
    UPDATE boards SET archived = 1 WHERE id = 'archived';
    INSERT INTO board_members SELECT id, 'owner' FROM boards;
    INSERT INTO organization_boards (board_id, organization_id) VALUES
      ('legacy', 'org-a'), ('new', 'org-a'), ('copy', 'org-a'), ('copy-none', 'org-a'), ('foreign', 'org-b'), ('archived', 'org-a');
    ${boardClassificationSchema}
    ${boardArchiveSchema}
    INSERT INTO board_archive_dates VALUES ('archived', 'owner', ${archivedAt});`);
  const service = createBoardClassification(db, { archiveNow: () => archiveTime, ...options });
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const save = (expected, input = catalog) => transaction(() => service.save('org-a', expected, input));
  const publish = (expected, reader = 'owner') => {
    const { raised, ...result } = transaction(() => service.publish('org-a', expected, { reader }));
    return raised.length ? { ...result, raised } : result;
  };
  const init = (id, copyLabelId, copyFloorId) => transaction(() => service.initialize(id, 'org-a', copyLabelId, copyFloorId));
  const assign = (id, expectedVersion, catalogVersion, labelId, reason) => transaction(() => service.assign(id, 'org-a', {
    expectedVersion, catalogVersion, labelId, reason,
  }));
  return { db, service, transaction, save, publish, init, assign, archivedAt, at(time) { archiveTime = time; } };
}

test('publishes an ordered private draft with independent monotone catalog versions', t => {
  const f = fixture(t);
  const empty = { version: 0, publishedVersion: 0, published: null, draft: null };
  assert.deepEqual(f.service.admin('org-a'), empty);
  assert.deepEqual(f.publish(0), { state: empty, changed: false, publishedChanged: false });
  assert.deepEqual(f.service.read('legacy', 'org-a'), { version: 0, catalogVersion: 0, labelId: null, labels: [] });
  const input = { ...catalog, labels: [{ ...publicLabel, name: '  Niveau  publ\u0069c  ', description: '  Pour le partage\r\nexterne  ',
    guidelineUrl: 'https://EXAMPLE.TEST:443/politique#partage' }, internal, secret] };
  const drafted = f.save(0, input).state;
  const normalized = { ...catalog, labels: [{ ...publicLabel, name: 'Niveau public', description: 'Pour le partage\nexterne',
    guidelineUrl: 'https://example.test/politique#partage' }, internal, secret] };
  assert.deepEqual(drafted, { ...empty, version: 1, draft: normalized });
  assert.deepEqual(createBoardClassification(f.db).admin('org-a'), drafted);
  assert.deepEqual(f.service.read('legacy', 'org-a').labels, []);
  assert.equal(f.save(1, normalized).changed, false);
  assert.throws(() => f.publish(0), { code: 'classification_catalog_changed' });
  assert.deepEqual(f.publish(1), { state: { version: 2, publishedVersion: 1, published: normalized, draft: null },
    changed: true, publishedChanged: true });
  assert.deepEqual(f.service.read('legacy', 'org-a'), { version: 0, catalogVersion: 1, labelId: null, labels: normalized.labels });
  assert.deepEqual(f.service.admin('org-b'), empty);
  assert.equal(f.save(2, normalized).changed, false);
  const withDraft = f.save(2, catalog).state;
  assert.equal(withDraft.publishedVersion, 1);
  assert.deepEqual(f.transaction(() => f.service.discard('org-a', 3)), {
    state: { version: 4, publishedVersion: 1, published: normalized, draft: null }, changed: true,
  });
  assert.equal(f.transaction(() => f.service.discard('org-a', 4)).changed, false);
  f.save(4, catalog);
  f.save(5, normalized);
  assert.deepEqual(f.publish(6), {
    state: { version: 7, publishedVersion: 1, published: normalized, draft: null }, changed: true, publishedChanged: false,
  });
});

test('validates slugs, normalized names, values and direct HTTPS references', t => {
  const f = fixture(t);
  for (const invalid of [
    { ...catalog, defaultId: 'absent' }, { ...catalog, labels: [] },
    { ...catalog, labels: Array.from({ length: 31 }, (_, index) => label(`label-${index}`, `Niveau ${index}`)) },
    { ...catalog, labels: [internal, { ...internal, name: 'Autre' }] },
    { labels: [label('first', 'Équipe A'), label('second', '  E\u0301QUIPE\t A ')], defaultId: null },
    ...[
      { id: 'Upper' }, { description: 'x'.repeat(241) }, { name: 'x'.repeat(49) }, { color: 'aquamarine' },
      { guidelineUrl: 'http://example.test' }, { guidelineUrl: 'https://team@example.test/guide' },
      { guidelineUrl: 'https://@example.test/' }, { guidelineUrl: 'https:///example.test/' },
      { guidelineUrl: `https://example.test/${'x'.repeat(2050)}` },
    ].map(fields => ({ ...catalog, labels: [publicLabel, { ...internal, ...fields }, secret] })),
  ]) assert.throws(() => f.save(0, invalid), { code: 'invalid_request' });
  assert.equal(f.service.admin('org-a').version, 0);
  assert.equal(f.save(0).changed, true);
});

test('initializes defaults and explicit copies in scope, and requires matching versions plus reasons for a downgrade', t => {
  const f = fixture(t);
  f.save(0);
  f.publish(1);
  assert.deepEqual(f.init('new'), { version: 0, catalogVersion: 1, labelId: internal.id, labels: catalog.labels });
  assert.equal(f.init('new', publicLabel.id).labelId, internal.id);
  assert.equal(f.init('copy', secret.id).labelId, secret.id);
  assert.equal(f.init('copy-none', null).labelId, null);
  assert.equal(f.service.belongsTo('copy', 'org-a'), true);
  assert.equal(f.service.belongsTo('copy', 'org-b'), false);
  assert.equal(f.service.belongsTo('personal', null), false);
  assert.equal(f.service.belongsTo('archived', 'org-a'), true);
  assert.throws(() => f.service.read('copy', 'org-b'), { code: 'board_not_found' });
  assert.throws(() => f.init('foreign'), { code: 'board_not_found' });
  assert.throws(() => f.service.label('personal', 'org-a'), { code: 'board_not_found' });
  assert.deepEqual(f.service.label('copy', 'org-a'), secret);

  const upgraded = f.assign('new', 0, 1, secret.id);
  assert.deepEqual(upgraded, { classification: { version: 1, catalogVersion: 1, labelId: secret.id, labels: catalog.labels },
    label: secret, previous: internal, reason: null, changed: true });
  assert.throws(() => f.assign('new', 1, 0, internal.id), { code: 'classification_catalog_changed' });
  assert.throws(() => f.assign('new', 0, 1, internal.id), { code: 'board_classification_changed' });
  assert.throws(() => f.assign('new', 1, 1, 'absent'), { code: 'classification_label_unavailable' });
  assert.throws(() => f.assign('new', 1, 1, internal.id, '  '), { code: 'classification_reason_required' });
  assert.throws(() => f.assign('new', 1, 1, null), { code: 'classification_reason_required' });
  const lowered = f.assign('new', 1, 1, publicLabel.id, '  De\u0301classement documenté  ');
  assert.equal(lowered.reason, 'Déclassement documenté');
  assert.deepEqual(lowered.previous, secret);
  assert.equal(f.assign('new', 2, 1, publicLabel.id).changed, false);
  assert.equal(f.assign('new', 2, 1, null, 'Décision de l’organisation').classification.version, 3);
  assert.equal(f.service.label('new', 'org-a'), null);
});

test('protects labels used by recoverable boards until the shared cutoff and enforces the outer transaction', t => {
  const f = fixture(t);
  for (const action of [() => f.service.save('org-a', 0, catalog), () => f.service.publish('org-a', 0),
    () => f.service.discard('org-a', 0), () => f.service.initialize('archived', 'org-a'),
    () => f.service.assign('archived', 'org-a', { expectedVersion: 0, catalogVersion: 0, labelId: null })]) {
    assert.throws(action, /SQLite transaction/u);
  }
  f.save(0);
  f.publish(1);
  f.init('archived', secret.id);
  const reduced = { labels: [publicLabel, internal], defaultId: null };
  f.save(2, reduced);
  f.at(f.archivedAt + archiveRecoveryWindow - 1);
  assert.throws(() => f.publish(3), { code: 'classification_label_in_use', status: 409 });
  assert.equal(f.service.admin('org-a').publishedVersion, 1);
  assert.deepEqual(f.service.admin('org-a').draft, reduced);
  assert.deepEqual(f.service.label('archived', 'org-a'), secret);
  f.at(f.archivedAt + archiveRecoveryWindow);
  assert.equal(f.publish(3).state.publishedVersion, 2);
  assert.equal(f.service.read('archived', 'org-a').labelId, secret.id);
  f.db.exec("DELETE FROM organization_boards WHERE board_id = 'archived'");
  assert.equal(f.service.belongsTo('archived', 'org-a'), false);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM board_classifications').get().count, 0);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('reopens persisted draft and classifications while preserving rollback of an uncommitted assignment', t => {
  const directory = mkdtempSync(join(tmpdir(), 'canevif-classification-'));
  const path = join(directory, 'classification.sqlite');
  const f = fixture(t, path);
  t.after(() => {
    for (const suffix of ['', '-journal', '-shm', '-wal']) rmSync(path + suffix, { force: true });
    rmdirSync(directory);
  });
  f.save(0);
  f.publish(1);
  f.init('new');
  const draft = f.save(2, { labels: [publicLabel, internal, secret], defaultId: publicLabel.id }).state;
  f.db.close();

  const reopened = new DatabaseSync(path);
  try {
    reopened.exec(`PRAGMA foreign_keys = ON; ${boardClassificationSchema}`);
    const classification = createBoardClassification(reopened);
    assert.deepEqual(classification.admin('org-a'), draft);
    assert.deepEqual(classification.label('new', 'org-a'), internal);
    reopened.exec('BEGIN IMMEDIATE');
    assert.equal(classification.assign('new', 'org-a', { expectedVersion: 0, catalogVersion: 1, labelId: secret.id }).classification.version, 1);
    reopened.exec('ROLLBACK');
    assert.equal(classification.read('new', 'org-a').version, 0);
    assert.deepEqual(classification.label('new', 'org-a'), internal);
  } finally { reopened.close(); }
});

test('an orphaned space default from a legacy runtime must be repaired before creation or republication', t => {
  const f = fixture(t);
  f.save(0);
  f.publish(1);
  f.db.exec(`INSERT INTO private_spaces VALUES ('space-a', 'org-a', 'Espace A');
    UPDATE organization_boards SET space_id = 'space-a' WHERE board_id = 'new';`);
  const setDefault = (expectedVersion, catalogVersion, labelId) => f.transaction(() =>
    f.service.setSpaceDefault('space-a', 'org-a', { expectedVersion, catalogVersion, labelId }));
  assert.equal(setDefault(0, 1, secret.id).classification.version, 1);

  const legacyPublished = { ...catalog, labels: [publicLabel, internal] };
  f.db.prepare(`UPDATE organization_classifications SET published = ?, version = 3, published_version = 2
    WHERE organization_id = 'org-a'`).run(JSON.stringify(legacyPublished));
  assert.deepEqual(f.service.spaceDefault('space-a', 'org-a'), { version: 1, catalogVersion: 2, overrideId: secret.id,
    organizationDefaultId: internal.id, labels: legacyPublished.labels });
  assert.throws(() => f.init('new'), { code: 'classification_label_unavailable' });
  f.save(3, catalog);
  assert.throws(() => f.publish(4), { code: 'classification_label_in_use' });

  const repaired = setDefault(1, 2, null);
  assert.deepEqual(repaired.previous, { id: secret.id, name: secret.id });
  assert.deepEqual(repaired.classification, { version: 2, catalogVersion: 2, overrideId: null,
    organizationDefaultId: internal.id, labels: legacyPublished.labels });
  assert.equal(f.init('new').labelId, internal.id);
  assert.equal(f.publish(4).state.publishedVersion, 3);
  assert.equal(f.service.spaceDefault('space-a', 'org-a').overrideId, null);
});

test('automatic promotion retains the replication restriction of the manual floor and restores that floor when matches disappear', t => {
  const f = fixture(t);
  f.save(0, floorCatalog);
  f.publish(1);
  const initial = f.init('new');
  const payload = { catalogVersion: 1, classificationVersion: initial.version, suggestedId: secret.id };
  const auto = (boardId, input) => f.transaction(() => f.service.applyAutomatic(boardId, 'org-a', input));
  assert.throws(() => f.service.applyAutomatic('new', 'org-a', payload), /SQLite transaction/u);

  const promoted = auto('new', payload);
  const higherWithFloor = { ...secret, restrictReplication: true };
  const effective = { ...initial, version: 1, labelId: secret.id,
    automatic: { baseLabelId: restrictedFloor.id, restrictReplication: true } };
  assert.deepEqual(promoted, { changed: true, classification: effective, label: higherWithFloor, previous: restrictedFloor });
  assert.deepEqual(f.service.read('new', 'org-a'), effective);
  assert.deepEqual(f.service.label('new', 'org-a'), higherWithFloor);
  assert.deepEqual(f.service.publishedLabels(new Set(['org-a'])).get('org-a').get(secret.id), secret);
  const persisted = () => f.db.prepare('SELECT organization_id, base_label_id FROM board_automatic_classifications WHERE board_id = ?').get('new');
  assert.deepEqual({ ...persisted() }, { organization_id: 'org-a', base_label_id: restrictedFloor.id });

  assert.deepEqual(auto('new', { ...payload, suggestedId: null }), { changed: false });
  assert.deepEqual(auto('new', { catalogVersion: 0, classificationVersion: 1, suggestedId: null }), { changed: false });
  assert.deepEqual(auto('new', { ...payload, classificationVersion: 1 }), { changed: false });
  assert.deepEqual(f.service.read('new', 'org-a'), effective);
  assert.equal(persisted().base_label_id, restrictedFloor.id);

  const reset = auto('new', { ...payload, classificationVersion: 1, suggestedId: null });
  assert.deepEqual(reset, { changed: true, classification: { ...initial, version: 2 }, label: restrictedFloor, previous: higherWithFloor });
  assert.equal(persisted(), undefined);
  assert.deepEqual(f.service.label('new', 'org-a'), restrictedFloor);

  const unclassified = f.init('legacy', null);
  const raisedFromNone = auto('legacy', payload);
  assert.deepEqual(raisedFromNone.classification.automatic, { baseLabelId: null, restrictReplication: false });
  const resetToNone = auto('legacy', { ...payload, classificationVersion: 1, suggestedId: null });
  assert.deepEqual(resetToNone.classification, { ...unclassified, version: 2 });
  assert.equal(resetToNone.label, null);
});

test('a copied automatic floor still blocks retiring its label even when no effective assignment uses that label', t => {
  const f = fixture(t);
  f.save(0, floorCatalog);
  f.publish(1);
  f.init('new');
  const { classification: source } = f.transaction(() => f.service.applyAutomatic('new', 'org-a', {
    catalogVersion: 1, classificationVersion: 0, suggestedId: secret.id,
  }));
  const copied = f.init('copy', source.labelId, source.automatic.baseLabelId);
  assert.deepEqual(copied, { ...source, version: 0 });
  assert.deepEqual(f.service.label('copy', 'org-a'), { ...secret, restrictReplication: true });
  assert.deepEqual(f.service.openBoardLabels('org-a', ['copy']).map(row => ({ ...row })), [
    { board_id: 'copy', label_id: secret.id, base_label_id: restrictedFloor.id },
  ]);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM board_classifications WHERE label_id = ?').get(restrictedFloor.id).count, 0);

  const reduced = { labels: [publicLabel, secret], defaultId: publicLabel.id };
  f.save(2, reduced);
  const review = f.transaction(() => f.service.impact('org-a', 3, 'owner'));
  const floor = review.rows.find(row => row.id === restrictedFloor.id);
  assert.equal(floor.counts.active, 2);
  assert.equal(floor.blocked, true);
  assert.throws(() => f.publish(3), { status: 409, code: 'classification_label_in_use' });
  assert.deepEqual(f.service.admin('org-a').draft, reduced);
  assert.equal(f.service.admin('org-a').publishedVersion, 1);
  assert.deepEqual(f.service.read('copy', 'org-a'), copied);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('manually retaining an automatic label while lifting its inherited restriction requires a reason and permits caller rollback', t => {
  const f = fixture(t);
  f.save(0, floorCatalog);
  f.publish(1);
  f.init('new');
  const { classification: protectedState } = f.transaction(() => f.service.applyAutomatic('new', 'org-a', {
    catalogVersion: 1, classificationVersion: 0, suggestedId: secret.id,
  }));
  assert.throws(() => f.assign('new', protectedState.version, 1, secret.id), { status: 400, code: 'classification_reason_required' });
  assert.deepEqual(f.service.read('new', 'org-a'), protectedState);

  const decision = { expectedVersion: protectedState.version, catalogVersion: 1, labelId: secret.id, reason: 'Levée confirmée pour la recette.' };
  const rejectedByCaller = new Error('Caller rejected the lift');
  assert.throws(() => f.transaction(() => {
    const result = f.service.assign('new', 'org-a', decision);
    assert.equal(result.previous.restrictReplication, true);
    assert.equal(result.label.restrictReplication, undefined);
    assert.equal(result.changed, true);
    throw rejectedByCaller;
  }), error => error === rejectedByCaller);
  assert.deepEqual(f.service.read('new', 'org-a'), protectedState);
  assert.equal(f.service.label('new', 'org-a').restrictReplication, true);

  const committed = f.transaction(() => f.service.assign('new', 'org-a', decision));
  assert.equal(committed.reason, decision.reason);
  assert.equal(committed.classification.version, protectedState.version + 1);
  assert.equal(committed.classification.labelId, secret.id);
  assert.equal(committed.classification.automatic, undefined);
  assert.deepEqual(f.service.label('new', 'org-a'), secret);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM board_classification_manual_overrides').get().count, 0);
});

test('on every installation, neither a detection change nor a new order of levels lifts a copy restriction', t => {
  const f = fixture(t, ':memory:');
  const guarded = { ...secret, restrictReplication: true };
  f.save(0, { labels: [publicLabel, internal, guarded], defaultId: internal.id });
  f.publish(1);
  f.init('new');
  const auto = input => f.transaction(() => f.service.applyAutomatic('new', 'org-a', input));
  assert.equal(auto({ catalogVersion: 1, classificationVersion: 0, suggestedId: guarded.id }).changed, true);
  for (const suggestedId of [null, publicLabel.id]) {
    assert.deepEqual(auto({ catalogVersion: 1, classificationVersion: 1, suggestedId }), { changed: false });
  }
  f.save(f.service.admin('org-a').version, { labels: [guarded, publicLabel, internal], defaultId: internal.id });
  f.publish(f.service.admin('org-a').version);
  const { catalogVersion } = f.service.read('new', 'org-a');
  assert.deepEqual(auto({ catalogVersion, classificationVersion: 1, suggestedId: guarded.id }), { changed: false });
  assert.equal(f.service.label('new', 'org-a').restrictReplication, true);
  // Le propriétaire du tableau garde la main, avec un motif.
  assert.equal(f.assign('new', 1, catalogVersion, internal.id, 'Relu').changed, true);
});

test('a first level on an unclassified board lifts nothing', t => {
  const f = fixture(t, ':memory:', { ownerRules: () => ({ aiBlocks: () => false, visitorsAdmit: id => id === internal.id }) });
  f.save(0, { labels: [publicLabel, internal, secret], defaultId: null });
  f.publish(1);
  f.init('new');
  assert.equal(f.assign('new', 0, 1, internal.id).lifted, undefined);
  assert.equal(f.assign('new', 1, 1, secret.id).lifted, undefined);
  assert.deepEqual(f.assign('new', 2, 1, null, 'Relu').lifted, { restrictions: ['visitors'] });
  // Une analyse n’y revient pas non plus d’elle-même.
  const auto = (classificationVersion, suggestedId) => f.transaction(() => f.service.applyAutomatic('new', 'org-a', { catalogVersion: 1, classificationVersion, suggestedId }));
  assert.equal(auto(3, secret.id).changed, true);
  assert.deepEqual(auto(4, null), { changed: false });
});

test('owner rules hold through an automatic change of level', t => {
  for (const rules of [{ aiBlocks: id => id === secret.id, visitorsAdmit: () => true }, { aiBlocks: () => false, visitorsAdmit: id => id !== secret.id }]) {
    const f = fixture(t, ':memory:', { ownerRules: () => rules });
    f.save(0, { labels: [publicLabel, internal, secret], defaultId: internal.id });
    f.publish(1);
    f.init('new');
    const auto = (classificationVersion, suggestedId) => f.transaction(() => f.service.applyAutomatic('new', 'org-a', { catalogVersion: 1, classificationVersion, suggestedId }));
    assert.equal(auto(0, secret.id).changed, true);
    assert.deepEqual(auto(1, null), { changed: false });
    assert.equal(f.service.label('new', 'org-a').id, secret.id);
  }
  // Un niveau plus haut s’affiche ; celui d’avant reste dessous.
  const f = fixture(t, ':memory:', { ownerRules: () => ({ aiBlocks: id => id === internal.id, visitorsAdmit: id => id !== internal.id }) });
  f.save(0, { labels: [publicLabel, internal, secret], defaultId: publicLabel.id });
  f.publish(1);
  f.init('new');
  const auto = (classificationVersion, suggestedId) => f.transaction(() => f.service.applyAutomatic('new', 'org-a', { catalogVersion: 1, classificationVersion, suggestedId }));
  assert.equal(auto(0, internal.id).changed, true);
  assert.equal(auto(1, secret.id).changed, true);
  const { labelId, floorId } = f.service.delegation('new', 'org-a');
  assert.deepEqual([labelId, floorId], [secret.id, internal.id]);
  const lifted = f.assign('new', 2, 1, secret.id, 'Relu').lifted;
  assert.deepEqual(lifted, { restrictions: ['ai', 'visitors'], automatic: true });
});

test('a higher level that allows copies is shown, and the restriction below it still holds', t => {
  const f = fixture(t, ':memory:');
  const guarded = { ...secret, restrictReplication: true };
  const top = { ...internal, id: 'sommet', name: 'Sommet' };
  f.save(0, { labels: [internal, guarded, top], defaultId: internal.id });
  f.publish(1);
  f.init('new');
  const auto = (classificationVersion, suggestedId) => f.transaction(() => f.service.applyAutomatic('new', 'org-a', { catalogVersion: 1, classificationVersion, suggestedId }));
  assert.equal(auto(0, guarded.id).changed, true);
  assert.equal(auto(1, top.id).changed, true);
  const shown = () => { const { id, restrictReplication } = f.service.label('new', 'org-a'); return [id, restrictReplication]; };
  assert.deepEqual(shown(), [top.id, true]);
  auto(2, null);
  assert.deepEqual(shown(), [guarded.id, true]);
});

test('a board closed to the publisher never holds a publication back: its removed level moves up, as strict as before', t => {
  const f = fixture(t);
  const strict = { ...internal, restrictReplication: true };
  const top = { ...secret, restrictReplication: true };
  f.save(0, { labels: [publicLabel, strict, top], defaultId: publicLabel.id });
  f.publish(1);
  for (const id of ['legacy', 'new']) f.init(id, strict.id);
  f.init('copy', publicLabel.id);
  f.db.prepare("DELETE FROM board_members WHERE board_id IN ('legacy', 'copy')").run();
  const { version } = f.save(f.service.admin('org-a').version, { labels: [publicLabel, top], defaultId: publicLabel.id }).state;
  const review = f.transaction(() => f.service.impact('org-a', version, 'owner'));
  // « copy », « legacy », et rien d’autre : le nombre ne dit pas quels niveaux ils portent.
  assert.deepEqual([review.closed, review.rows.find(({ id }) => id === strict.id).counts.active], [2, 1]);
  assert.throws(() => f.publish(version), { code: 'classification_label_in_use' }, 'a board the publisher opens still holds');
  f.db.prepare("DELETE FROM board_members WHERE board_id = 'new'").run();
  assert.deepEqual(f.publish(version).raised.map(({ boardId, label: { id } }) => [boardId, id]).sort(), [['legacy', top.id], ['new', top.id]]);
  assert.equal(f.service.label('legacy', 'org-a').restrictReplication, true);
  assert.equal(f.service.label('copy', 'org-a').id, publicLabel.id);

  const open = f.save(f.service.admin('org-a').version, { labels: [publicLabel], defaultId: publicLabel.id }).state.version;
  assert.throws(() => f.publish(open), { code: 'classification_restriction_kept', status: 409 });
  f.db.prepare("UPDATE board_classifications SET label_id = 'public'").run();
  assert.throws(() => f.publish(open), { code: 'classification_restriction_kept', status: 409 }, 'the same refusal whatever the closed boards hold');
});
