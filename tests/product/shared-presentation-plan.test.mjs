import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const outlineFlags = ['presentationOutline', 'presentationOutlineParagraphs', 'presentationOutlineFrames', 'presentationOutlineFocus',
  'presentationOutlineParagraphFocus', 'presentationOutlineFrameFocus', 'presentationComments', 'presentationVeil'];
const send = (client, action, fields = {}) => client.send({ type: `shared-presentation-${action}`, draftScope: client.snapshot.draftScope, ...fields });
const state = (client, check) => client.next(message => message.type === 'shared-presentation' && (message.presentation === null ? check === null : check?.(message.presentation)))
  .then(message => message.presentation);
const at = id => presentation => presentation.frameId === id;
const refusal = (client, code) => client.next(message => message.type === 'error').then(message => assert.equal(message.code, code));

async function salon(t, planned = true) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const connections = [];
  t.after(async () => {
    try { await Promise.all(connections.map(connection => connection.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, reader] = await Promise.all(['Lou Origine', 'Jo Édition', 'Ari Lecture'].map(name => account(app.url, name)));
  const call = async (actor, path, method = 'GET', body, expected = 200) => {
    const { status, data } = await request(app.url, path, { cookie: actor.cookie, method, body, headers: { 'X-MonApp-Account': actor.id,
      'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Frames': '1', 'X-MonApp-Outline-Nesting': '1', 'X-MonApp-Outline-Objects': '1' } });
    assert.equal(status, expected, JSON.stringify(data));
    return data;
  };
  const place = (x, extra) => ({ id: randomUUID(), x, y: 0, w: 300, h: 200, ...extra });
  const [first, second] = [place(0, { type: 'frame', text: 'Zone A' }), place(400, { type: 'frame', text: 'Zone B' })];
  const note = place(800, { type: 'sticky', text: 'Une idée' });
  const card = place(1200, { type: 'rect', text: 'Une forme' });
  const { board } = await call(owner, '/api/boards/import', 'POST', { name: 'Plan suivi à plusieurs', objects: [first, second, note, card] }, 201);
  const path = `/api/boards/${board.id}`;
  for (const [actor, role] of [[editor, 'editor'], [reader, 'viewer']]) await call(owner, `${path}/share`, 'POST', { email: actor.email, role });
  const change = async (action, step, extra = {}) => {
    const { revision, draftScope } = await call(owner, path);
    const { outline } = await call(owner, `${path}/presentation-outline`);
    await call(owner, `${path}/presentation-outline`, 'PATCH', { action, objectId: step.id, observedRevision: revision,
      expectedVersion: outline.version, draftScope, ...(action === 'add' && { kind: step.type }), ...extra });
  };
  if (planned) for (const step of [note, second, card]) await change('add', step);
  async function connect(actor, plan = true) {
    const client = connectBoard(app.url, board.id, actor.cookie, [['account', actor.id], ...outlineFlags.map(flag => [flag, '1']), ...(plan ? [['presentationPlan', '1']] : [])]);
    connections.push(client);
    await client.open;
    const snapshot = await client.next(message => message.type === 'snapshot');
    assert.equal(snapshot.presentationPlan, plan ? true : undefined);
    return { ...client, snapshot };
  }
  const write = (client, op) => client.send({ type: 'op', draftScope: client.snapshot.draftScope, op: { id: randomUUID(), ...op } });
  return { owner, editor, reader, first, second, note, card, change, connect, write };
}

test('presenting together follows the plan from the shown step, and an older page still follows', async t => {
  const { owner, editor, reader, second, note, card, connect } = await salon(t);
  const [host, member, former] = await Promise.all([connect(owner), connect(editor), connect(reader, false)]);

  send(host, 'start', { frameId: second.id });
  const opened = await state(host, at(second.id));
  assert.deepEqual([opened.index, opened.count, opened.plan, opened.frameIds], [1, 3, true, [note.id, second.id, card.id]]);
  assert.equal((await state(member, at(second.id))).plan, true);
  // Une zone se suit comme avant sur une page ancienne.
  const legacyZone = await state(former, at(second.id));
  assert.deepEqual([legacyZone.plan, legacyZone.canvas], [undefined, undefined]);

  send(host, 'frame', { id: opened.id, step: 0, frameId: note.id });
  assert.equal((await state(member, at(note.id))).canvas, undefined);
  const legacyNote = await state(former, at(note.id));
  assert.equal(legacyNote.canvas, true);
  assert.equal(legacyNote.outlineTarget.id, note.id);
  // Une forme n’a pas d’équivalent : le canevas reste ouvert, sans vue imposée.
  send(host, 'frame', { id: opened.id, step: 1, frameId: card.id });
  const legacyCard = await state(former, at(card.id));
  assert.deepEqual([legacyCard.canvas, legacyCard.outlineTarget], [true, undefined]);

  // Les commentaires suivent les zones.
  await state(host, at(card.id));
  send(host, 'comments', { id: opened.id, step: 2, enabled: true });
  await refusal(host, 'shared_presentation_comments_unavailable');
});

test('the shared order stays the plan while it changes, then the zones once it is empty', async t => {
  const { owner, editor, first, second, note, card, change, connect, write } = await salon(t);
  const [host, member] = await Promise.all([connect(owner), connect(editor)]);
  send(host, 'start');
  const opened = await state(member, at(note.id));
  assert.equal(opened.index, 0);

  await change('move', note, { anchorId: card.id, side: 'after' });
  const moved = await state(member, ({ index }) => index === 2);
  assert.equal(moved.frameId, note.id);

  // Supprimée, l’étape montrée laisse la place à sa voisine ; le reste du plan ne bouge pas.
  write(host, { kind: 'delete', objectId: note.id });
  const next = await state(member, at(card.id));
  assert.deepEqual([next.index, next.count], [1, 2]);
  // Rendue invisible, une étape quitte aussi le plan.
  write(host, { kind: 'update', objectId: card.id, patch: { opacity: 0 } });
  assert.equal((await state(member, at(second.id))).count, 1);

  await change('remove', second);
  const zones = await state(member, ({ plan }) => !plan);
  assert.deepEqual([zones.frameId, zones.count], [second.id, 2]);
  await change('add', first);
  const planned = await state(member, ({ plan, frameId }) => plan && frameId === first.id);
  assert.equal(planned.count, 1);
  send(host, 'stop', { id: opened.id });
  await state(member, null);
});

test('only a page that knows the plan can take the lead of a planned presentation', async t => {
  const { owner, editor, note, connect } = await salon(t);
  const [host, former] = await Promise.all([connect(owner), connect(editor, false)]);
  send(former, 'start', { frameId: note.id });
  await refusal(former, 'invalid_request');
  send(host, 'start');
  const { id, step } = await state(host, at(note.id));
  send(host, 'handoff', { id, step, targetUserId: editor.id });
  await refusal(host, 'shared_presentation_target_unavailable');
  const current = await connect(editor);
  send(host, 'handoff', { id, step, targetUserId: editor.id });
  const { offer } = await current.next(message => message.type === 'shared-presentation-offer' && message.offer);
  send(current, 'accept', { id, offerId: offer.id });
  const led = await state(current, ({ canControl }) => canControl);
  assert.equal(led.frameId, note.id);
  assert.equal(led.frameIds.length, 3);
});

test('an older host, or a board without a plan, keeps presenting the zones', async t => {
  const { owner, editor, first, note, change, connect } = await salon(t, false);
  const [host, member] = await Promise.all([connect(owner), connect(editor)]);
  send(host, 'start');
  const zones = await state(member, at(first.id));
  assert.deepEqual([zones.plan, zones.count], [undefined, 2]);
  await change('add', note);
  assert.equal((await state(member, at(note.id))).plan, true);
  send(host, 'stop', { id: zones.id });
  await state(member, null);
  const former = await connect(editor, false);
  send(former, 'start');
  assert.deepEqual([(await state(host, at(first.id))).plan], [undefined]);
});
