import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { createVisitorLinkKey } from '../../server/visitor-link-key.mjs';
import { copyBase } from '../support/copies.mjs';
import { temporaryDatabase } from './support.mjs';

const oneHour = 3_600_000;

async function fixture(t) {
  const database = await temporaryDatabase();
  const opened = new Set();
  t.after(async () => { for (const store of opened) store.close(); await database.close(); });
  const open = (path = database.path) => {
    const store = createStore(path, {}, {}, undefined, { visitorLinksEnabled: true, visitorContributionEnabled: true });
    opened.add(store);
    return { ...store, links: store.visitorLinks, close() { opened.delete(store); store.close(); } };
  };
  const store = open();
  const [owner, other] = ['Nour', 'Camille'].map(name => store.createUser(name, `${name}@example.test`, 'fixture-unused'));
  const board = store.createBoard(owner.id, 'Atelier');
  return { path: database.path, keyPath: `${database.path}.visitor-link-key`, open, store, owner, other, board };
}

test('the owner alone gets the address of the current link back, after a restart too', async t => {
  const f = await fixture(t);
  assert.equal(existsSync(f.keyPath), false, 'aucune clé avant le premier lien');
  const { link, token } = f.store.links.create(f.board.id, f.owner.id, oneHour, null, 'contribute');
  assert.match(token, /^[\w-]{43}$/u);
  assert.equal(statSync(f.keyPath).mode & 0o777, 0o600);
  assert.equal(f.store.links.recall(f.board.id, f.owner.id, link.id), token);
  assert.throws(() => f.store.links.recall(f.board.id, f.other.id, link.id), { status: 404 });
  assert.equal(f.store.links.recall(f.board.id, f.owner.id, 'un-autre-lien'), null, 'jamais l’adresse d’un autre lien que celui affiché');
  f.store.close();

  const again = f.open();
  assert.equal(again.links.recall(f.board.id, f.owner.id, link.id), token);
  // Une phrase ajoutée ensuite ne change pas l’adresse.
  again.links.change(f.board.id, f.owner.id, link.id, { secret: { salt: 'a'.repeat(32), digest: 'b'.repeat(64) } });
  assert.equal(again.links.recall(f.board.id, f.owner.id, link.id), token);
  again.links.revoke(f.board.id, f.owner.id, link.id);
  assert.equal(again.links.recall(f.board.id, f.owner.id, link.id), null);
  assert.notEqual(again.links.create(f.board.id, f.owner.id, oneHour).token, token);
});

test('neither the database nor its backup holds the address or its key', async t => {
  const f = await fixture(t);
  const { link, token } = f.store.links.create(f.board.id, f.owner.id, oneHour);
  await copyBase(f.path, `${f.path}.copie`);
  const key = readFileSync(f.keyPath);
  // Toutes les lignes de toutes les tables, les valeurs binaires en trois écritures.
  using copied = new DatabaseSync(`${f.path}.copie`, { readOnly: true });
  const tables = copied.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE '%\\_fts%' ESCAPE '\\' AND name NOT LIKE 'sqlite_%'").all();
  const rows = tables.flatMap(({ name }) => copied.prepare(`SELECT * FROM "${name}"`).all()).flatMap(row => Object.values(row));
  const copy = rows.map(value => value instanceof Uint8Array ? ['hex', 'base64url', 'latin1'].map(form => Buffer.from(value).toString(form)).join(' ') : String(value)).join('\n');
  assert.ok(copy.includes(link.id) && copy.includes(f.board.id), 'la recherche lit bien les lignes');
  for (const secret of [token, key.toString('latin1'), key.toString('hex'), key.toString('base64url')]) assert.equal(copy.includes(secret), false);
  assert.equal(existsSync(`${f.path}.copie.visitor-link-key`), false);
  const restored = f.open(`${f.path}.copie`);
  assert.equal(restored.links.recall(f.board.id, f.owner.id, link.id), null);
  assert.equal(existsSync(`${f.path}.copie.visitor-link-key`), false, 'relire ne crée pas de clé');
});

test('a link issued before the key, or under another one, stays valid without being given back wrongly', async t => {
  const f = await fixture(t);
  const { link, token } = f.store.links.create(f.board.id, f.owner.id, oneHour);
  f.store.close();
  writeFileSync(f.keyPath, randomBytes(32));
  const changed = f.open();
  assert.equal(changed.links.recall(f.board.id, f.owner.id, link.id), null);
  assert.ok(changed.links.redeem(token), 'le lien en service ouvre toujours');
  changed.close();
  writeFileSync(f.keyPath, 'tronquée');
  const broken = f.open();
  assert.equal(broken.links.recall(f.board.id, f.owner.id, link.id), null);
});

test('two processes share one key, and a refused folder still issues links', async t => {
  const f = await fixture(t);
  const [first, second] = [createVisitorLinkKey(f.path), createVisitorLinkKey(f.path)];
  const token = first.issue('lien');
  assert.equal(second.issue('lien'), token);
  assert.equal(second.recall('lien'), token);
  const nowhere = createVisitorLinkKey('/dossier/absent/base.sqlite');
  assert.notEqual(nowhere.issue('lien'), nowhere.issue('lien'));
  assert.equal(nowhere.recall('lien'), null);
});
