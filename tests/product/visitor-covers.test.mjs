import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { accepted, covers, create, sticky, visitorBoardPath, visitorWorkshop } from '../support/visitor-guests.mjs';

const frame = (x, y, extra = {}) => ({ id: randomUUID(), type: 'frame', x, y, w: 600, h: 400, text: 'Synthèse', ...extra });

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
      headers: { 'X-Canevif-Visit': reading.id, 'X-Canevif-Visit-Projection-Channel': projectionChannel } }));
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
  const older = { 'X-Canevif-Visitor-Note-Removal': '1' };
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

test('a guest changes nothing of an object a curtain hides, whichever command carries the forged request', { timeout: 15_000 }, async t => {
  const { guest, zone, secret, caption, open, scene, cover, current, update } = await hiddenZone(t);
  const before = (await scene()).objects;
  const text = async (object, next, format = null) => ({ kind: 'text', objectId: object.id, createdRevision: await guest.generation(object.id),
    expected: { text: object.text, format: null }, text: next, format });
  const bold = { version: 1, label: { basis: secret.text, runs: [{ start: 0, end: 4, bold: true }] } };
  for (const forged of [
    await text(secret, 'Montant falsifié'), await text(caption, 'Légende falsifiée'), await text(secret, secret.text, bold),
    await update(secret, { color: '#a7f3d0' }), await update(secret, { layer: 40 }), await update(zone, { text: 'Autre titre' }),
    // Même resté sous son rideau, il garde sa place et sa taille, sauf à suivre l’étape déplacée.
    await update(secret, { x: 1060 }, { frameParentId: zone.id }), await update(caption, { w: 220 }),
  ]) await refused(guest.edit([forged]));
  await refused(guest.edit([await update(zone, { x: 1100 }), await update(secret, { x: 1140 }), await update(caption, { x: 1350 })]));
  // Le refus porte sur le geste entier, objet visible compris.
  await refused(guest.edit([await update(open, { color: '#a7f3d0' }), await update(secret, { color: '#a7f3d0' })]));
  assert.deepEqual((await scene()).objects, before);

  // Une page plus ancienne passe par ses propres commandes.
  const older = async (command, object = secret) => {
    const { contribution } = await guest.read({ 'X-Canevif-Visitor-Edits': undefined });
    const { createdRevision } = contribution.notes.find(note => note.id === object.id);
    return guest.post({ id: randomUUID(), kind: 'update', objectId: object.id, expectedCreatedRevision: createdRevision, ...command },
      { 'X-Canevif-Visitor-Edits': undefined });
  };
  await refused(older({ expected: { text: secret.text }, patch: { text: 'Montant falsifié' } }));
  await refused(older({ expected: { color: secret.color, fill: null }, patch: { color: '#a7f3d0' } }));
  assert.deepEqual((await scene()).objects, before);
  await accepted(older({ expected: { text: open.text }, patch: { text: 'Contexte précisé' } }, open));

  await cover.turn('reveal', zone);
  await accepted(guest.edit([await text(secret, 'Montant public')]));
  assert.equal((await current(secret.id)).text, 'Montant public');
});

test('a reading page does not learn that a visible object shares its group with a hidden one', { timeout: 15_000 }, async t => {
  const zone = frame(1000, 0);
  const [mixed, shown] = [randomUUID(), randomUUID()];
  const objects = [zone, sticky(1040, 80, { groupId: mixed }), sticky(0, 0, { text: 'Seule visible', groupId: mixed }),
    sticky(0, 400, { groupId: shown }), sticky(200, 400, { groupId: shown })];
  const { server, owner, boardId, link } = await visitorWorkshop(t, objects);
  await accepted(server.call(`/api/boards/${boardId}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' }));
  const cover = covers({ server, owner, boardId });
  await cover.pin(zone);
  await cover.turn('hide', zone);
  const reader = await server.guest(await server.link(owner, boardId, 'read'), { contributes: false });
  const { objects: read } = await reader.read({ 'X-Canevif-Visitor-Edits': undefined });
  assert.deepEqual(read.filter(({ type }) => type === 'sticky').map(({ groupId }) => groupId), [undefined, shown, shown]);
  assert.equal(JSON.stringify(read).includes(mixed), false);
});

test('a visible area carries a link hidden by its far end, and nothing else moves that link', { timeout: 15_000 }, async t => {
  const step = sticky(2000, 0, { text: 'Masquée' });
  const area = frame(0, 0);
  const near = sticky(40, 40, { text: 'Départ', frameParentId: area.id });
  const link = { id: randomUUID(), type: 'connector', x: 200, y: 200, w: 100, h: 60, fromId: near.id, toId: step.id, frameParentId: area.id };
  const { guest, current, update, ...workshop } = await visitorWorkshop(t, [step, area, near, link]);
  const cover = covers(workshop);
  await cover.pin(step);
  await cover.turn('hide', step);
  await refused(guest.edit([await update(link, { x: 260 }, { frameParentId: area.id })]));
  await accepted(guest.edit([await update(area, { x: 60 }), await update(near, { x: 100 }), await update(link, { x: 260 })]));
  assert.equal((await current(link.id)).x, 260);
});

test('a hidden step only moves: neither its size, its area nor its formatting changes under a forged request', { timeout: 15_000 }, async t => {
  const around = frame(0, 0, { w: 900, h: 700, text: 'Autour' });
  const step = sticky(60, 60, { frameParentId: around.id });
  const title = { id: randomUUID(), type: 'text', x: 3000, y: 0, w: 300, h: 60, text: 'Titre réservé' };
  const { guest, scene, update, ...workshop } = await visitorWorkshop(t, [around, step, title]);
  const cover = covers(workshop);
  for (const object of [step, title]) {
    await cover.pin(object);
    await cover.turn('hide', object);
  }
  const formats = async () => (await guest.read()).textFormats ?? [];
  const before = (await scene()).objects;
  for (const forged of [await update(step, { w: 170 }), await update(step, { h: 150 }), await update(step, { x: 70 }, { frameParentId: null }),
    { kind: 'text', objectId: title.id, createdRevision: await guest.generation(title.id), expected: { text: title.text, format: null },
      text: title.text, format: { version: 1, label: { basis: title.text, runs: [{ start: 0, end: 5, bold: true }] } }, h: 90 },
  ]) await refused(guest.edit([forged]));
  assert.deepEqual((await scene()).objects, before);
  assert.deepEqual(await formats(), []);
});

test('what does not carry a hidden object gives no reason to move it', { timeout: 15_000 }, async t => {
  const { guest, caption, scene, update } = await hiddenZone(t);
  const elsewhere = frame(4000, 0);
  await accepted(guest.edit([create(elsewhere)]));
  const before = (await scene()).objects;
  await refused(guest.edit([await update(elsewhere, { x: 4050 }), await update(caption, { x: 1350 })]));
  await refused(guest.edit([await update(elsewhere, { color: '#a7f3d0' }), await update(caption, { x: 1300.1 })]));
  assert.deepEqual((await scene()).objects, before);
});

test('a guest writes no comment on a note under a curtain', { timeout: 15_000 }, async t => {
  const { server, owner, boardId, link, zone, secret, open, cover } = await hiddenZone(t);
  await accepted(server.call(`/api/boards/${boardId}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' }));
  const issued = await server.call(`/api/boards/${boardId}/visitor-link`, { ...owner, method: 'POST', body: { durationHours: 1, role: 'contribute', noteComments: true } });
  assert.equal(issued.status, 201);
  const guest = await server.guest({ token: issued.data.token, id: issued.data.link.id });
  const comment = async object => server.call('/api/visitors/comments', { cookie: guest.cookie, headers: guest.headers, method: 'POST',
    body: { id: randomUUID(), objectId: object.id, expectedCreatedRevision: await guest.generation(object.id), text: 'Remarque' } });
  await refused(comment(secret));
  assert.equal((await comment(open)).status, 201);
  await cover.turn('reveal', zone);
  assert.equal((await comment(secret)).status, 201);
});

test('a text a guest deletes then undoes comes back to every open page with its background and its step', { timeout: 15_000 }, async t => {
  const text = { id: randomUUID(), type: 'text', x: 0, y: 0, w: 200, h: 40, text: 'Titre surligné' };
  const workshop = await visitorWorkshop(t, [text]);
  const { server, owner, boardId, guest } = workshop;
  await covers(workshop).pin(text);
  const member = await server.member(owner, boardId, '&textBackgrounds=1&presentationOutline=1');
  const { revision } = await server.scene(owner, boardId);
  await member.write(undefined, undefined, { kind: 'update', objectId: text.id, patch: {},
    expectedTextBackground: { observedRevision: revision, expectedColor: null, color: '#bde9e1' } }, 'op-text-background');
  const deletion = randomUUID();
  await accepted(guest.edit([{ kind: 'delete', objectId: text.id, createdRevision: await guest.generation(text.id) }], deletion));
  const creation = ({ op }) => op?.kind === 'create' && op.object.id === text.id;
  const returned = member.next(frame => creation(frame) || frame.operations?.some(creation));
  const planned = member.next(({ type }) => type === 'presentation-outline-changed');
  await accepted(guest.history('undo', deletion));
  const frame = await returned;
  assert.equal((frame.operations?.find(creation) ?? frame).textBackground, '#bde9e1');
  await planned;
});
