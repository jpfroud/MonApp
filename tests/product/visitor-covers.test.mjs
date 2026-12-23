import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { accepted, create, sticky, visitorBoardPath, visitorWorkshop } from '../support/visitor-guests.mjs';

const outlineFormats = { 'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Frames': '1', 'X-MonApp-Outline-Nesting': '1', 'X-MonApp-Outline-Objects': '1' };
const frame = (x, y, extra = {}) => ({ id: randomUUID(), type: 'frame', x, y, w: 600, h: 400, text: 'Synthèse', ...extra });

/** Épingle une étape au plan, puis la masque ou la montre : seule la personne qui anime le peut. */
function covers({ server, owner, boardId }) {
  const outline = `/api/boards/${boardId}/presentation-outline`;
  const send = (path, body) => accepted(server.call(path, { ...owner, headers: outlineFormats, method: 'PATCH', body }));
  const steps = async () => (await accepted(server.call(outline, { ...owner, headers: outlineFormats }))).outline;
  return {
    async pin(object) {
      const [{ version }, { revision, draftScope }] = await Promise.all([steps(), server.scene(owner, boardId)]);
      await send(outline, { action: 'add', kind: object.type, objectId: object.id, observedRevision: revision, expectedVersion: version, draftScope });
    },
    async turn(action, object) {
      const { generation } = (await steps()).steps.find(({ id }) => id === object.id);
      const { draftScope } = await server.scene(owner, boardId);
      return send(`${outline}/covers`, { action, objectId: object.id, generation, draftScope });
    },
  };
}

/** Une zone masquée, sa note, une légende posée dessus sans y être rangée, et une note à l’écart. */
async function hiddenZone(t) {
  const zone = frame(1000, 0);
  const secret = sticky(1040, 80, { text: 'Montant réservé', frameParentId: zone.id });
  const caption = { id: randomUUID(), type: 'text', x: 1300, y: 300, w: 200, h: 40, text: 'Légende réservée' };
  const open = sticky(0, 0, { text: 'Contexte' });
  const workshop = await visitorWorkshop(t, [zone, secret, caption, open]);
  const cover = covers(workshop);
  await cover.pin(zone);
  await cover.turn('hide', zone);
  return { ...workshop, cover, zone, secret, caption, open };
}

const refused = async response => {
  const { status, data } = await response;
  assert.deepEqual([status, data.code], [409, 'presentation_outline_step_hidden']);
};

test('a reading page never receives what a hidden step covers, not even as a live change', { timeout: 15_000 }, async t => {
  const zone = frame(1000, 0);
  const secret = sticky(1040, 80, { text: 'Montant réservé', frameParentId: zone.id });
  const open = sticky(0, 0, { text: 'Contexte' });
  const { server, owner, boardId, link } = await visitorWorkshop(t, [zone, secret, open]);
  await accepted(server.call(`/api/boards/${boardId}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' }));
  const cover = covers({ server, owner, boardId });
  await cover.pin(zone);
  const reading = await server.link(owner, boardId, 'read');
  const reader = await server.guest(reading, { contributes: false });
  const live = server.socket('/api/visitors/live', reader.cookie, { type: 'join', linkId: reading.id });
  t.after(() => live.terminate());
  const frames = [];
  live.on('message', raw => frames.push(raw.toString()));
  const next = async (type, from = 0) => {
    const signal = AbortSignal.timeout(4000);
    for (;;) {
      const found = frames.slice(from).map(raw => JSON.parse(raw)).find(message => message.type === type);
      if (found) return found;
      await once(live, 'message', { signal });
    }
  };
  const { projectionChannel } = await next('ready');
  const attest = async () => {
    const snapshot = await accepted(server.call(visitorBoardPath, { cookie: reader.cookie,
      headers: { 'X-MonApp-Visit': reading.id, 'X-MonApp-Visit-Projection-Channel': projectionChannel } }));
    live.send(JSON.stringify({ type: 'projection-base', basis: snapshot.projectionBasis }));
    return snapshot;
  };
  const member = await server.member(owner, boardId);

  // Étape montrée : le changement arrive seul, sans relire le tableau.
  await attest();
  await member.write(secret.id, { text: 'Montant public' });
  const delta = await next('projection-delta');
  assert.deepEqual(delta.objects.map(({ text }) => text), ['Montant public']);
  live.send(JSON.stringify({ type: 'projection-applied', ack: delta.ack }));

  const beforeCover = frames.length;
  await cover.turn('hide', zone);
  await next('projection-refresh', beforeCover);
  const hidden = await attest();
  assert.equal(JSON.stringify(hidden).includes('Montant'), false);

  const covered = frames.length;
  await member.write(secret.id, { text: 'Montant réservé' });
  await member.write(open.id, { text: 'Contexte précisé' });
  await next('projection-refresh', covered);
  const after = await attest();
  assert.deepEqual(after.objects.map(({ type, text }) => [type, text]), [['frame', 'Étape masquée'], ['sticky', 'Contexte précisé']]);
  for (const raw of frames.slice(beforeCover)) assert.equal(/Montant|réservé/u.test(raw), false, raw.slice(0, 200));
});

test('a guest leaves what a hidden step covers in place, and takes the step elsewhere with its content', { timeout: 15_000 }, async t => {
  const { guest, zone, secret, caption, open, scene, current, update } = await hiddenZone(t);
  const before = (await scene()).objects;
  await refused(guest.edit([await update(secret, { x: 0, y: 400 }, { frameParentId: null })]));
  await refused(guest.edit([{ kind: 'delete', objectId: secret.id, createdRevision: await guest.generation(secret.id) },
    { kind: 'delete', objectId: zone.id, createdRevision: await guest.generation(zone.id) }]));
  // Le refus porte sur le geste entier : la note libre qui l’accompagne ne bouge pas non plus.
  await refused(guest.edit([await update(open, { x: 60 }), await update(caption, { x: 0, y: 300 })]));
  // Ni un objet visible glissé sous le rideau, ni un rideau agrandi par-dessus lui : il disparaîtrait pour tous.
  await refused(guest.edit([await update(open, { x: 1040, y: 80 }, { frameParentId: zone.id })]));
  await refused(guest.edit([await update(zone, { x: open.x - 40, y: open.y - 40, w: 4000, h: 2000 })]));
  // Partie sans sa légende, l’étape la découvrirait.
  await refused(guest.edit([await update(zone, { x: 2000 }), await update(secret, { x: 2040 })]));
  assert.deepEqual((await scene()).objects, before);

  await accepted(guest.edit([await update(zone, { x: 2000 }), await update(secret, { x: 2040 }), await update(caption, { x: 2300 })]));
  assert.deepEqual([(await current(zone.id)).x, (await current(secret.id)).x, (await current(caption.id)).x], [2000, 2040, 2300]);
});

test('the guests of one board share what reading it may cost, and never make those of another board wait', { timeout: 30_000 }, async t => {
  const { server, owner, guest, zone, secret, caption, update } = await hiddenZone(t);
  const curtain = frame(0, 0);
  const crowd = Array.from({ length: 4_999 }, (_, rank) => ({ id: randomUUID(), type: 'rect', x: 1_000 + rank * 30, y: 0, w: 20, h: 20 }));
  const boardId = await server.board(owner, 'Grand tableau', [curtain, ...crowd]);
  const cover = covers({ server, owner, boardId });
  await cover.pin(curtain);
  await cover.turn('hide', curtain);
  const link = await server.link(owner, boardId);
  const visits = [await server.guest(link), await server.guest(link)];
  const createdRevision = await visits[0].generation(curtain.id);
  // Poussée jusque-là, l’étape couvrirait des formes visibles : chaque essai est refusé après lecture du tableau entier.
  const push = visit => visit.edit([{ kind: 'update', objectId: curtain.id, createdRevision, expected: { x: 0 }, patch: { x: 900 } }]);
  const elsewhere = [await update(zone, { x: 2000 }), await update(secret, { x: 2040 }), await update(caption, { x: 2300 })];
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const codes = [];
  for (let time = 0; time < 10; time += 1) codes.push((await push(visits[time % 2])).data.code);
  assert.deepEqual(codes, [...Array(8).fill('presentation_outline_step_hidden'), 'rate_limited', 'rate_limited']);
  await accepted(guest.edit(elsewhere));

  // Faute de crédit, une annulation attend : elle n’est pas perdue.
  t.mock.timers.tick(1_000);
  const moved = randomUUID();
  await accepted(visits[0].edit([{ kind: 'update', objectId: curtain.id, createdRevision, expected: { x: 0 }, patch: { x: -700 } }], moved));
  const again = () => visits[1].edit([{ kind: 'update', objectId: curtain.id, createdRevision, expected: { x: -700 }, patch: { x: 900 } }]);
  for (let time = 0; time < 7; time += 1) await refused(again());
  const early = await visits[0].history('undo', moved);
  assert.deepEqual([early.status, early.data.code], [429, 'rate_limited']);
  t.mock.timers.tick(1_000);
  await accepted(visits[0].history('undo', moved));
});

test('undoing never lifts a curtain: neither a move made before it, nor a deletion under it', { timeout: 15_000 }, async t => {
  const zone = frame(1000, 0);
  const moved = sticky(0, 0, { text: 'Déplacée avant' });
  const { server, owner, boardId, guest, scene, current, update } = await visitorWorkshop(t, [zone, moved]);
  const cover = covers({ server, owner, boardId });
  await cover.pin(zone);
  const entered = randomUUID();
  await accepted(guest.edit([await update(moved, { x: 1040, y: 80 }, { frameParentId: zone.id })], entered));
  await cover.turn('hide', zone);
  const before = (await scene()).objects;
  await refused(guest.history('undo', entered));
  assert.deepEqual((await scene()).objects, before);

  // Supprimée avant que l’étape ne se cache, la note y revient ; si la zone est partie entre-temps, elle ne revient pas à découvert.
  const removal = async () => {
    await cover.turn('reveal', zone);
    const id = randomUUID();
    await accepted(guest.edit([{ kind: 'delete', objectId: moved.id, createdRevision: await guest.generation(moved.id) }], id));
    await cover.turn('hide', zone);
    return id;
  };
  await accepted(guest.history('undo', await removal()));
  assert.equal((await current(moved.id)).frameParentId, zone.id);
  const removed = await removal();
  await (await server.member(owner, boardId)).write(zone.id, { x: 3000 });
  await refused(guest.history('undo', removed));
  assert.equal(await current(moved.id), undefined);
  await cover.turn('reveal', zone);
  await accepted(guest.history('undo', removed));
  assert.equal((await current(moved.id)).text, 'Déplacée avant');
});

test('the removal of an older page brings no note back into the open', { timeout: 15_000 }, async t => {
  const zone = frame(1000, 0);
  // Rangée dans la zone, cette note en dépasse : sa suppression la rendrait détachée, donc à découvert.
  const wide = sticky(1500, 100, { text: 'Dépasse de la zone', frameParentId: zone.id });
  const whole = sticky(1040, 100, { text: 'Tient dans la zone', frameParentId: zone.id });
  const { server, owner, boardId, guest, current } = await visitorWorkshop(t, [zone, wide, whole]);
  const cover = covers({ server, owner, boardId });
  await cover.pin(zone);
  const older = { 'X-MonApp-Visitor-Note-Removal': '1' };
  const removal = async (object, id = randomUUID()) => {
    const { revision, contribution } = await guest.read(older);
    const { createdRevision } = contribution.notes.find(note => note.id === object.id);
    return guest.post({ id, kind: 'delete', objectId: object.id, observedRevision: revision, expectedCreatedRevision: createdRevision }, older);
  };
  /** Supprimée à découvert, avant que l’étape ne se cache. */
  const remove = async object => {
    await cover.turn('reveal', zone);
    const id = randomUUID();
    await accepted(removal(object, id));
    await cover.turn('hide', zone);
    return id;
  };
  const undo = targetOperationId => guest.post({ id: randomUUID(), kind: 'undo', removeNote: true, targetOperationId }, older);

  await accepted(undo(await remove(whole)));
  assert.equal((await current(whole.id)).frameParentId, zone.id);
  // Personne ne supprime ce qu’un rideau lui cache.
  await refused(removal(whole));
  await refused(undo(await remove(wide)));
  assert.equal(await current(wide.id), undefined);

  const again = await remove(whole);
  await (await server.member(owner, boardId)).write(zone.id, { x: 3000 });
  await refused(undo(again));
  assert.equal(await current(whole.id), undefined);
});

test('a hidden area cannot be taken out of its step to uncover what sticks out of it', { timeout: 15_000 }, async t => {
  const step = frame(1000, 0);
  const inner = frame(1300, 100, { w: 300, h: 200, text: 'Sous-zone', frameParentId: step.id });
  const note = sticky(1500, 120, { text: 'Dépasse de l’étape', frameParentId: inner.id });
  const { guest, scene, update, ...workshop } = await visitorWorkshop(t, [step, inner, note]);
  const cover = covers(workshop);
  await cover.pin(step);
  await cover.turn('hide', step);
  const before = (await scene()).objects;
  await refused(guest.edit([await update(inner, { x: 1300, y: 100 }, { frameParentId: null })]));
  assert.deepEqual((await scene()).objects, before);
});

test('a guest cannot undo the creation of an object that became a hidden step', { timeout: 15_000 }, async t => {
  const { guest, scene, ...workshop } = await visitorWorkshop(t);
  const cover = covers(workshop);
  const added = sticky(0, 0, { text: 'Devenue une étape' });
  const id = randomUUID();
  await accepted(guest.edit([create(added)], id));
  await cover.pin(added);
  await cover.turn('hide', added);
  await refused(guest.history('undo', id));
  assert.deepEqual((await scene()).objects.map(object => object.id), [added.id]);
  await cover.turn('reveal', added);
  await accepted(guest.history('undo', id));
  assert.deepEqual((await scene()).objects, []);
});
