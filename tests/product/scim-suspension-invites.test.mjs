import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { workspaceAdministrationSchema } from '../../server/workspace-administration-schema.mjs';
import { temporaryDatabase } from './support.mjs';

const directory = { id: '00000000-0000-4000-8000-000000000003', organizationId: '', oidcIssuer: null };

test('a person suspended by the directory leaves no invitation open to come back by', async t => {
  const database = await temporaryDatabase();
  createStore(database.path).close();
  const db = new DatabaseSync(database.path);
  db.exec(workspaceAdministrationSchema);
  const store = createStore(database.path);
  t.after(async () => { store.close(); db.close(); await database.close(); });
  const owner = store.createUser('Camille', 'camille@example.test', 'fixture-unused');
  const visitor = store.createUser('Luc', 'luc@example.test', 'fixture-unused');
  const { id: organizationId } = store.organizations.create(owner.id, 'Atelier');
  const scope = { ...directory, organizationId };
  const { id: suspended } = store.scimDirectory.create(scope, { userName: 'nour@example.test', displayName: 'Nour', externalId: null, active: true });
  db.prepare('INSERT INTO organization_admins (organization_id, user_id, granted_by, granted_at) VALUES (?, ?, ?, ?)').run(organizationId, suspended, owner.id, Date.now());
  const boards = [owner.id, suspended].map(id => store.createBoard(id, 'Plan').id);
  const token = () => randomBytes(32).toString('hex'), later = Date.now() + 3_600_000;
  const invite = author => { const hash = token(); store.organizations.createInvite(organizationId, author, hash, later); return hash; };
  const share = (author, board) => { const hash = token(); store.createInvite(board, author, 'editor', hash, later); return hash; };
  const closed = [invite(suspended)], kept = [invite(owner.id)];
  const closedBoard = share(suspended, boards[1]), keptBoard = share(owner.id, boards[0]);

  store.scimDirectory.patch(scope, suspended, { active: false });
  assert.throws(() => store.organizations.redeemInvite(closed[0], visitor.id), { status: 404 });
  assert.throws(() => store.redeemInvite(closedBoard, visitor.id), { status: 404 });
  store.redeemInvite(keptBoard, visitor.id);
  store.organizations.redeemInvite(kept[0], visitor.id);
  const revoked = db.prepare("SELECT count(*) AS count FROM organization_audit WHERE organization_id = ? AND type = 'organization.invite.revoked'").get(organizationId);
  assert.equal(revoked.count, 1);

  store.scimDirectory.patch(scope, suspended, { active: true });
  assert.throws(() => store.organizations.redeemInvite(closed[0], owner.id), { status: 404 }, 'le retour du compte ne rouvre rien');
});
