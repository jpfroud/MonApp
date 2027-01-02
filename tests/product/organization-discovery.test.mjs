import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardClassificationSchema } from '../../server/board-classification.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { createLibrarySearch, librarySearchSchema } from '../../server/library-search.mjs';
import { createOrganizationDiscovery, organizationDiscoverySchema } from '../../server/organization-discovery.mjs';
import { organizationSchema } from '../../server/organizations.mjs';

const rule = (id, phrases, objectTypes = []) => ({ id, name: `Règle ${id}`, phrases, objectTypes });
const invalid = { status: 400, code: 'invalid_request' };
const missingBoard = { status: 404, code: 'board_not_found' };

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE boards (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0) STRICT;
    CREATE TABLE board_members (board_id TEXT, user_id TEXT, PRIMARY KEY (board_id, user_id)) STRICT;
    CREATE TABLE board_objects (board_id TEXT REFERENCES boards(id), id TEXT, payload TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (board_id, id)) STRICT;
    CREATE TABLE board_details (board_id TEXT PRIMARY KEY, description TEXT, status TEXT) STRICT;
    CREATE TABLE comments (id TEXT PRIMARY KEY, board_id TEXT REFERENCES boards(id), body TEXT NOT NULL) STRICT;
    CREATE TABLE comment_revisions (comment_id TEXT PRIMARY KEY, deleted_at TEXT) STRICT;
    ${organizationSchema}
    ${librarySearchSchema}
    ${organizationDiscoverySchema}
    ${boardClassificationSchema}
    INSERT INTO organizations VALUES ('org-a', 'Organisation A'), ('org-b', 'Organisation B'), ('unused', 'Organisation isolée');
    INSERT INTO boards (id) VALUES ('current'), ('empty'), ('foreign'), ('personal');
    INSERT INTO organization_boards (board_id, organization_id) VALUES ('current', 'org-a'), ('empty', 'org-a'), ('foreign', 'org-b');
  `);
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
  const library = createLibrarySearch(db, transaction);
  const discovery = createOrganizationDiscovery(db);
  const save = (expectedVersion, rules, id = 'org-a') => transaction(() => discovery.save(id, { expectedVersion, rules }));
  const insertObject = db.prepare('INSERT INTO board_objects (board_id, id, payload) VALUES (?, ?, ?)');
  function object(boardId, id, type, text, fields) {
    const item = { id, type, text, ...fields };
    insertObject.run(boardId, id, JSON.stringify(item));
    library.setObject(boardId, item);
  }
  return { db, discovery, save, transaction, library, object };
}

test('discovery stores only canonical per-organization rules guarded by a version and caller transaction', t => {
  const { db, discovery, save, transaction } = fixture(t);
  const empty = { version: 0, rules: [] };
  assert.deepEqual(discovery.read('org-a'), empty);
  assert.deepEqual(save(0, []), { discovery: empty, changed: false });
  assert.throws(() => discovery.save('org-a', { expectedVersion: 0, rules: [] }), /SQLite transaction/u);
  assert.throws(() => discovery.read('absent'), { status: 404, code: 'organization_not_found' });

  const raw = [{ ...rule('personnel', ['  E\u0301quipe  d’organisation  ', 'Jalon-test'], ['sticky', 'card']), name: '  E\u0301quipe  projet ' }];
  const canonical = [{ ...rule('personnel', ['Équipe d’organisation', 'Jalon-test'], ['sticky', 'card']), name: 'Équipe projet' }];
  const version1 = { version: 1, rules: canonical };
  assert.deepEqual(save(0, raw), { discovery: version1, changed: true });
  assert.deepEqual(save(1, canonical), { discovery: version1, changed: false });
  assert.throws(() => save(0, canonical), { status: 409, code: 'discovery_changed' });
  assert.deepEqual(discovery.read('org-b'), empty);
  assert.deepEqual(createOrganizationDiscovery(db).read('org-a'), version1);
  assert.throws(() => transaction(() => {
    discovery.save('org-a', { expectedVersion: 1, rules: [] });
    throw new Error('Audit indisponible');
  }), /Audit indisponible/u);
  assert.deepEqual(discovery.read('org-a'), version1);
  assert.deepEqual(save(1, []), { discovery: { version: 2, rules: [] }, changed: true });

  save(0, canonical, 'unused');
  db.exec("DELETE FROM organizations WHERE id = 'unused'");
  assert.equal(db.prepare("SELECT count(*) AS count FROM organization_discovery WHERE organization_id = 'unused'").get().count, 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('suggestions follow current published order for actual matches and preserve old results without a mapping', t => {
  const { db, discovery, transaction, object } = fixture(t);
  const first = { id: 'first', name: 'Premier niveau', color: 'blue' };
  const high = { id: 'high', name: 'Niveau élevé', color: 'red' };
  const more = { id: 'more', name: 'Maximum', color: 'amber' };
  const catalog = labels => JSON.stringify({ labels, defaultId: null });
  db.prepare('INSERT INTO organization_classifications VALUES (?, 2, 1, ?, ?)')
    .run('org-a', catalog([first, high]), catalog([first, high, more]));
  assert.deepEqual(discovery.published('org-a'), { version: 1, labels: [first, high] });
  const save = (catalogVersion, rules) => transaction(() => discovery.save('org-a', {
    expectedVersion: 0, rules, ...(catalogVersion !== undefined && { catalogVersion }),
  }));
  const mapped = (id, text, level) => ({ ...rule(id, [text]), minimumLabelId: level });
  const low = mapped('low', 'Dossier neuf', first.id);
  const highest = mapped('highest', 'Projet pilote', high.id);
  assert.throws(() => save(undefined, [low]), invalid);
  assert.throws(() => save(0, [low]), { status: 409, code: 'discovery_catalog_changed' });
  assert.throws(() => save(1, [mapped('draft', 'Mot privé', more.id)]), { status: 409, code: 'discovery_level_unavailable' });
  assert.throws(() => save(1, [mapped('malformed', 'Mot privé', 'Un identifiant')]), invalid);
  const unassigned = mapped('unassigned', 'Référence', null);
  assert.deepEqual(save(1, [highest, low, unassigned]).discovery.rules, [highest, low, rule('unassigned', ['Référence'])]);
  assert.deepEqual(Array.from(discovery.levelReferences('org-a'), row => ({ ...row })), [
    { labelId: 'first', rules: 1 }, { labelId: 'high', rules: 1 },
  ]);
  assert.deepEqual([...discovery.levelReferences('org-b')], []);
  object('current', 'reference', 'sticky', 'Référence');
  assert.deepEqual(discovery.scan('current', 'org-a'), { version: 1, matchedRules: 1, matchedObjects: 1 });
  object('current', 'one', 'sticky', 'Projet pilote et dossier neuf');
  db.exec("UPDATE boards SET revision = 6 WHERE id = 'current'");
  assert.deepEqual(discovery.scan('current', 'org-a'), { version: 1, matchedRules: 3, matchedObjects: 2,
    suggestion: { ...high, rank: 2, currentRank: 0, catalogVersion: 1, boardRevision: 6 } });
  db.exec("INSERT INTO board_classifications VALUES ('current', 'org-a', 1, 'high')");
  db.prepare("UPDATE organization_classifications SET published_version = 2, published = ? WHERE organization_id = 'org-a'")
    .run(catalog([high, first]));
  assert.deepEqual(discovery.scan('current', 'org-a'), { version: 1, matchedRules: 3, matchedObjects: 2,
    suggestion: { ...first, rank: 2, currentRank: 1, catalogVersion: 2, boardRevision: 6 } });
});

test('discovery bounds the catalog and accepts only literal Unicode word sequences and known object types', t => {
  const { discovery, save, transaction } = fixture(t);
  const valid = rule('words', ['العمل الجماعي', 'a\u0308', '42', 'AND', 'Équipe d’organisation', 'Jalon-test']);
  for (const bad of [
    null, [null], [rule('bad', [])], [rule('bad', [''])], [rule('bad', ['x'.repeat(81)])],
    [rule('bad', ['"test" OR anywhere'])], [rule('bad', ['frag*'])], [rule('bad', ['NEAR(chaîne courte)'])],
    [rule('bad', ['body:texte'])], [rule('bad', ['\u0000terme'])], [rule('bad', ['\ud800'])],
    [{ ...valid, name: 'x'.repeat(81) }], [{ ...valid, name: '' }], [{ ...valid, id: 'double espace' }],
    [valid, valid], [{ ...valid, description: 'Champ imprévu' }],
    [rule('bad', ['facture'], ['image'])], [rule('bad', ['facture'], ['sticky', 'sticky'])],
    [rule('bad', Array.from({ length: 21 }, () => 'facture'))],
    Array.from({ length: 101 }, (_, k) => rule(`limit-${k}`, ['facture'])),
    Array.from({ length: 26 }, (_, k) => rule(`limit-${k}`, Array.from({ length: 20 }, (_, i) => `phrase ${i}`))),
  ]) assert.throws(() => save(0, bad), invalid);
  for (const expectedVersion of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, '0']) {
    assert.throws(() => transaction(() => discovery.save('org-a', { expectedVersion, rules: [] })), invalid);
  }
  assert.equal(save(0, [valid]).discovery.rules[0].phrases[1], 'ä');
});

test('discovery counts exact current object matches without exposing content, comments, or other boards', t => {
  const { db, discovery, save, library, object } = fixture(t);
  assert.deepEqual(discovery.scan('current', 'org-a'), { version: 0, matchedRules: 0, matchedObjects: 0 });
  object('current', 'same', 'sticky', 'Équipe contrat privé et dossier pilote');
  object('current', 'card', 'card', 'Plan de test', { cardDescription: 'Contrat PRIVE' });
  object('current', 'doc', 'document', encodeBoardDocument({ title: 'Suite logique', blocks: [] }));
  object('current', 'wrong-type', 'table', 'Suite logique');
  object('current', 'prefix', 'sticky', 'Équipement contractuel');
  object('current', 'gaps', 'sticky', 'Équipe nouveau contrat');
  object('current', 'literal', 'rect', 'OR');
  object('current', 'stale', 'sticky', 'Équipe contrat privé');
  db.exec("UPDATE board_objects SET deleted = 1 WHERE id = 'stale'");
  object('foreign', 'same', 'sticky', 'Diffusion du contrat');
  object('personal', 'same', 'sticky', 'Diffusion du contrat');
  library.setBoard('current', 'Diffusion du contrat');
  library.setComment('current', 'comment', 'Diffusion du contrat');

  save(0, [
    rule('words-in-order', ['EQUIPE CONTRAT'], ['sticky']),
    rule('any-phrase', ['dossier pilote', 'contrat privé']),
    rule('only-document', ['suite logique'], ['document']),
    rule('word-or', ['OR']),
    rule('title-comment-foreign', ['diffusion du contrat']),
  ]);
  save(0, [rule('different-policy', ['équipe contrat'])], 'org-b');
  const before = db.prepare('SELECT total_changes() AS count').get().count;
  assert.deepEqual(discovery.scan('current', 'org-a'), { version: 1, matchedRules: 4, matchedObjects: 4 });
  assert.deepEqual(discovery.scan('empty', 'org-a'), { version: 1, matchedRules: 0, matchedObjects: 0 });
  assert.deepEqual(discovery.scan('foreign', 'org-b'), { version: 1, matchedRules: 0, matchedObjects: 0 });
  assert.equal(db.prepare('SELECT total_changes() AS count').get().count, before);
  for (const [boardId, organizationId] of [
    ['current', 'org-b'], ['foreign', 'org-a'], ['personal', 'org-a'], ['absent', 'org-a'], ['current', null],
  ]) assert.throws(() => discovery.scan(boardId, organizationId), missingBoard);

  object('foreign', 'other', 'sticky', 'Équipe contrat exact');
  assert.deepEqual(discovery.scan('foreign', 'org-b'), { version: 1, matchedRules: 1, matchedObjects: 1 });
  assert.deepEqual(discovery.scan('current', 'org-a'), { version: 1, matchedRules: 4, matchedObjects: 4 });
  db.exec("UPDATE boards SET archived = 1 WHERE id = 'current'");
  assert.throws(() => discovery.scan('current', 'org-a'), missingBoard);
});

test('a rule still finds the text as it is written, whatever form the home search also keeps', t => {
  const { discovery, save, object } = fixture(t);
  const phrases = ['main-d’œuvre', 'Łódź', 'Straße', 'كتاب سري', '机密文件', 'गोपनीय'];
  save(0, phrases.map((phrase, index) => rule(`r${index}`, [phrase])));
  phrases.forEach((phrase, index) => object('current', `o${index}`, 'sticky', `a ${phrase} b`));
  // Le mot qui sépare les deux formes ne réunit pas la fin de l’une et le début de l’autre.
  object('current', 'edge', 'sticky', 'cœur secret projet');
  const scanned = discovery.scan('current', 'org-a');
  assert.deepEqual([scanned.matchedRules, scanned.matchedObjects], [phrases.length, phrases.length]);
  save(1, [rule('edge', ['projet coeur'])]);
  assert.equal(discovery.scan('current', 'org-a').matchedObjects, 0);
});
