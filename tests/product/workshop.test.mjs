import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('workshop results stay private until closure and survive a restart', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, attendee, outsider] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Luc'), account(app.url, 'Robin'),
  ]);
  const created = await request(app.url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Atelier de décisions' },
  });
  const path = `/api/boards/${created.data.board.id}`;
  const endpoint = `${path}/workshop`;
  await request(app.url, `${path}/share`, {
    cookie: owner.cookie, method: 'POST', body: { email: attendee.email, role: 'viewer' },
  });
  const workshop = (user, body) => request(app.url, endpoint, {
    cookie: user.cookie, method: body ? 'POST' : 'GET', body,
  });

  assert.ok((await workshop(outsider)).status >= 400);
  assert.ok((await workshop(attendee, { action: 'timer-start', durationSeconds: 30 })).status >= 400);
  const timer = await workshop(owner, { action: 'timer-start', durationSeconds: 90 });
  assert.ok(timer.data.timer.endsAt > Date.now());
  assert.equal((await workshop(attendee)).data.timer.endsAt, timer.data.timer.endsAt);
  const poll = await workshop(owner, { action: 'vote-start', title: 'À livrer en premier', options: ['Navigation', 'Diagrammes'] });
  const [first, second] = poll.data.vote.options;
  const choice = await workshop(attendee, { action: 'vote-cast', optionId: first.id });
  assert.equal(choice.data.vote.myOptionId, first.id);
  await workshop(attendee, { action: 'vote-cast', optionId: second.id });
  const hidden = await workshop(owner);
  assert.equal(hidden.data.vote.myOptionId, null);
  assert.deepEqual(hidden.data.vote.options.map(({ count }) => count), [0, 0]);
  assert.ok((await workshop(attendee, { action: 'vote-close' })).status >= 400);
  const closed = await workshop(owner, { action: 'vote-close' });
  assert.equal(closed.data.vote.active, false);
  assert.deepEqual(closed.data.vote.options.map(({ count }) => count), [0, 1]);
  assert.ok((await workshop(attendee, { action: 'vote-cast', optionId: first.id })).status >= 400);

  await app.close();
  app = await startServer(database.path);
  const restored = await workshop(owner);
  assert.deepEqual(restored.data.vote, closed.data.vote);
  assert.equal(restored.data.timer.endsAt, timer.data.timer.endsAt);
});
