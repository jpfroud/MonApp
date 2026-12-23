import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visitorServer } from '../support/visitor-guests.mjs';

const visitorEvents = ({ type }) => type.startsWith('board.visitor_link.');

test('the organization log names who opens, widens and cuts a visitor link, and never holds its address', async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Propriétaire de recette');
  const ok = async (path, options, status) => {
    const answer = await server.call(path, { ...owner, ...options });
    assert.equal(answer.status, status, `${path} : ${answer.status} ${answer.data?.code ?? ''}`);
    return answer.data;
  };
  const { organization } = await ok('/api/organizations', { method: 'POST', body: { name: 'Organisation de recette' } }, 201);
  const base = `/api/organizations/${organization.id}`;
  const labels = [{ id: 'ouvert', name: 'Ouvert', description: 'Partage permis', color: 'teal', guidelineUrl: null, restrictReplication: false }];
  const { state } = await ok(`${base}/classification`, { method: 'PUT', body: { expectedVersion: 0, catalog: { labels, defaultId: 'ouvert' } } }, 200);
  await ok(`${base}/classification/publish`, { method: 'POST', body: { expectedVersion: state.version } }, 200);
  await ok(`${base}/visitor-link-policy`, { method: 'PUT', body: { mode: 'contribute', expectedVersion: 0, allowedLabelIds: ['ouvert'] } }, 200);
  const { space } = await ok(`${base}/spaces`, { method: 'POST', body: { name: 'Salon de recette' } }, 201);
  const { board } = await ok('/api/boards', { method: 'POST', body: { name: 'Tableau de recette', spaceId: space.id } }, 201);
  const path = `/api/boards/${board.id}`;
  const { classification } = await ok(`${path}/classification`, {}, 200);
  const { draftScope } = await ok(path, {}, 200);
  await ok(`${path}/classification`, { method: 'PUT', body: { expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId: 'ouvert', draftScope } }, 200);

  const journal = async () => (await ok(`${base}/audit`, {}, 200)).events;
  const { link, token } = await ok(`${path}/visitor-link`, { method: 'POST', body: { role: 'read', durationHours: 1 } }, 201);
  const linkPath = `${path}/visitor-link/${link.id}`;
  await ok(linkPath, { method: 'PATCH', body: { role: 'contribute' } }, 200);
  // Redemander le même droit ne change rien et n’écrit rien.
  await ok(linkPath, { method: 'PATCH', body: { role: 'contribute' } }, 200);
  // Un geste refusé ne laisse pas de trace d’un changement qui n’a pas eu lieu.
  const stranger = await server.account('Autre personne');
  assert.notEqual((await server.call(linkPath, { ...stranger, method: 'DELETE' })).status, 200);
  await ok(linkPath, { method: 'DELETE' }, 200);
  await ok(linkPath, { method: 'DELETE' }, 200);

  const events = (await journal()).filter(visitorEvents);
  assert.deepEqual(events.map(({ type, previousRole, role }) => [type, previousRole, role]).reverse(), [
    ['board.visitor_link.created', null, 'viewer'],
    ['board.visitor_link.role_changed', 'viewer', 'editor'],
    ['board.visitor_link.revoked', 'editor', null],
  ]);
  for (const event of events) {
    assert.deepEqual([event.actorId, event.subjectId, event.boardId, event.spaceId], [owner.account, link.id, board.id, space.id]);
  }
  assert.ok(!JSON.stringify(await journal()).includes(token), 'l’adresse du lien ne paraît pas au journal');
});
