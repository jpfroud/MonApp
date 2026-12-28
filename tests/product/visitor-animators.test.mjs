import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { sticky, visitorServer } from '../support/visitor-guests.mjs';

async function room(t) {
  const server = await visitorServer(t);
  const owner = await server.account('Lou Atelier@example.test');
  const editor = await server.account('Sami Discret');
  const boardId = await server.board(owner, 'Séance', [sticky(0, 0)]);
  const path = `/api/boards/${boardId}`;
  const { token } = (await server.call(`${path}/invite`, { ...owner, method: 'POST', body: { role: 'editor' } })).data;
  await server.call('/api/invites/redeem', { ...editor, method: 'POST', body: { token } });
  let version = 0;
  const setting = async (animatorsShown, person = owner) => {
    const { draftScope } = (await server.call(path, person)).data;
    const answer = await server.call(`${path}/appearance/settings`, { ...person, method: 'PATCH', body: { animatorsShown, expectedVersion: version, draftScope } });
    if (answer.status === 200) version = answer.data.settings.version;
    return answer.status;
  };
  const link = await server.link(owner, boardId, 'read');
  const watch = async () => {
    const live = await (await server.guest(link)).live();
    assert.deepEqual([live.ready.presence, live.ready.animators], [undefined, 1]);
    live.send({ type: 'visitor-animators-watch' });
    return live;
  };
  return { server, owner, editor, boardId, path, setting, watch };
}
/** Attend que le dernier message de ce type convienne. */
async function latest(live, type, found) {
  const signal = AbortSignal.timeout(4000);
  for (;;) {
    const frame = live.frames.findLast(received => received.type === type);
    if (frame && found(frame)) return frame;
    await once(live.ws, 'message', { signal });
  }
}

test('a view-only visitor sees and follows facilitators alone, only while the owner allows it', { timeout: 40_000 }, async t => {
  const { server, owner, editor, boardId, path, setting, watch } = await room(t);
  const [host, other] = [await server.member(owner, boardId), await server.member(editor, boardId)];
  const reader = await watch();
  assert.deepEqual(await latest(reader, 'visitor-people', () => true), { type: 'visitor-people', total: 0, people: [] }, 'off at first');
  assert.equal(await setting(true, editor), 403, 'the setting belongs to the owner');

  assert.equal(await setting(true), 200);
  const { people: [animator], total } = await latest(reader, 'visitor-people', ({ people }) => people.length > 0);
  assert.deepEqual([animator.name, total, Object.keys(animator).sort()], ['Lou Atelier', 1, ['color', 'id', 'name']]);
  host.send({ type: 'view', view: { x: 10, y: 20, zoom: 1.5 } });
  other.send({ type: 'view', view: { x: 999, y: 999, zoom: 1 } });
  reader.send({ type: 'visitor-follow', id: animator.id });
  const { view } = await latest(reader, 'visitor-follow-view', ({ view }) => view.x === 10);
  assert.deepEqual([view.y, view.zoom], [20, 1.5]);

  // Un éditeur qui n’anime pas, un identifiant de compte ou inventé : la même réponse, et aucun nom.
  for (const id of [editor.account, owner.account, 'anime-0123']) {
    reader.send({ type: 'visitor-follow', id });
    assert.equal((await latest(reader, 'visitor-follow-ended', message => message.id === id)).reason, 'left');
  }
  // Le refus rend l’identifiant que cette page vient d’envoyer ; tout le reste vient du serveur.
  const wire = JSON.stringify(reader.frames.filter(({ type }) => type !== 'visitor-follow-ended'));
  for (const secret of ['Sami', editor.account, owner.account, 'example.test', '999']) assert.equal(wire.includes(secret), false, secret);
  // Personne n’apprend qui regarde.
  assert.equal(JSON.stringify([...host.frames, ...other.frames]).includes('visiteur-'), false);

  reader.send({ type: 'visitor-follow', id: animator.id });
  const started = await server.call(`${path}/private-workshop`, { ...owner, method: 'POST', body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  assert.equal(started.status, 200);
  assert.equal((await latest(reader, 'visitor-follow-ended', ({ id }) => id === animator.id)).reason, 'paused');
  const seen = reader.frames.filter(({ type }) => type === 'visitor-follow-view').length;
  host.send({ type: 'view', view: { x: -500, y: 20, zoom: 1.5 } });
  reader.send({ type: 'visitor-follow', id: animator.id });
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(reader.frames.filter(({ type }) => type === 'visitor-follow-view').length, seen, 'no view during a private round');
  await server.call(`${path}/private-workshop`, { ...owner, method: 'POST', body: { action: 'close', roundId: started.data.round.id } });
  host.send({ type: 'view', view: { x: -500, y: 20, zoom: 1.5 } });

  reader.send({ type: 'visitor-follow', id: animator.id });
  await latest(reader, 'visitor-follow-view', ({ view }) => view.x === -500);
  assert.equal(await setting(false), 200);
  await latest(reader, 'visitor-people', ({ people }) => people.length === 0);
  assert.equal(reader.frames.findLast(({ type }) => type === 'visitor-follow-ended').reason, 'left');
});

test('someone who stops facilitating through any route is no longer followed', { timeout: 20_000 }, async t => {
  const { server, owner, editor, boardId, path, setting, watch } = await room(t);
  const appoint = await server.call(`${path}/facilitators/${editor.account}`, { ...owner, method: 'PUT', body: { facilitator: true } });
  assert.equal(appoint.status, 200, JSON.stringify(appoint.data));
  await setting(true);
  const host = await server.member(editor, boardId);
  const reader = await watch();
  const { people: [animator] } = await latest(reader, 'visitor-people', ({ people }) => people.length > 0);
  host.send({ type: 'view', view: { x: 10, y: 20, zoom: 1.5 } });
  reader.send({ type: 'visitor-follow', id: animator.id });
  await latest(reader, 'visitor-follow-view', ({ view }) => view.x === 10);
  const lowered = await server.call(`${path}/share`, { ...owner, method: 'PATCH', body: { userId: editor.account, role: 'viewer', expectedRole: 'editor' } });
  assert.equal(lowered.status, 200, JSON.stringify(lowered.data));
  const seen = () => reader.frames.filter(({ type }) => type === 'visitor-follow-view').length;
  const before = seen();
  host.send({ type: 'view', view: { x: -500, y: 20, zoom: 1.5 } });
  await latest(reader, 'visitor-follow-ended', ({ id }) => id === animator.id);
  assert.equal(seen(), before);
});

test('a view-only visitor who sends anything else is still disconnected', { timeout: 20_000 }, async t => {
  const { setting, watch } = await room(t);
  await setting(true);
  for (const message of [{ type: 'visitor-cursor', x: 1, y: 1 }, { type: 'visitor-identity', name: 'Ana', animal: 'cat' }, { type: 'visitor-reaction', kind: 'love' },
    { type: 'visitor-follow' }, { type: 'visitor-follow', id: 7 }, { type: 'visitor-animators-watch', more: 1 }]) {
    const reader = await watch();
    const closed = once(reader.ws, 'close', { signal: AbortSignal.timeout(4000) });
    reader.send(message);
    await closed;
  }
});
