import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { visitorBoardLimits, visitorEditLimit } from '../../server/visitor-board-edits.mjs';
import { visitorRemovalLimit } from '../../server/visitor-edit-fields.mjs';
import { createVisitorLinkUsage, visitorLinkByteLimit } from '../../server/visitor-link-usage.mjs';
import { createVisitorRateLimits } from '../../server/visitor-links.mjs';
import { accepted, create, pixel, sticky, visitorServer, visitorWorkshop as workshop } from '../support/visitor-guests.mjs';

const row = (count, y = 0, extra = {}) => Array.from({ length: count }, (_, index) => sticky(index * 200, y, extra));
const picture = (bytes, x = 0) => ({ id: randomUUID(), type: 'image', x, y: 0, w: 72, h: 72, text: '', url: `${pixel.slice(0, 22)}${'A'.repeat(bytes - 22)}` });
/** Trait d’environ 330 Kio : le plus long que le tableau accepte. */
const stroke = () => ({ id: randomUUID(), type: 'pen', x: 0, y: 0, w: 100, h: 100, color: '#223344', strokeWidth: 2.5,
  points: Array.from({ length: 8192 }, (_, index) => ({ x: index % 100 + 0.123456789012, y: index % 97 + 0.123456789012 })) });
const removal = async (guest, objects) => {
  const generations = new Map((await guest.read()).contribution.edits.objects);
  return objects.map(({ id }) => ({ kind: 'delete', objectId: id, createdRevision: generations.get(id) }));
};
async function refused(scene, response, code, label = code) {
  const { revision } = await scene();
  const { status, data } = await response();
  assert.equal(data.code, code, `${label} : ${status} ${JSON.stringify(data)}`);
  assert.equal((await scene()).revision, revision, label);
  return status;
}

test('a guest deletes at most what the board can give back, and undoing a paste leaves the trash of the members alone', async t => {
  const notes = row(visitorRemovalLimit + 1);
  const { guest, scene, server, boardId, update, current } = await workshop(t, notes);
  await refused(scene, async () => guest.edit(await removal(guest, notes)), 'visitor_edit_unrecoverable');
  const removed = await accepted(guest.edit(await removal(guest, notes.slice(1))));
  assert.equal((await scene()).objects.length, 1);
  const undone = await accepted(guest.history('undo', removed.history.undo));
  assert.equal((await scene()).objects.length, notes.length);
  const again = await accepted(guest.history('redo', undone.history.redo));
  await accepted(guest.history('undo', again.history.undo));
  assert.deepEqual((await scene()).objects.map(({ id }) => id).sort(), notes.map(({ id }) => id).sort());

  // Ce qu’une autre personne vient de supprimer reste à rétablir après le collage annulé d’un invité.
  const database = server.database();
  t.after(() => database.close());
  const kept = () => database.prepare('SELECT object_id FROM board_object_preimages WHERE board_id = ?').all(boardId).map(entry => entry.object_id);
  const last = await accepted(guest.edit(await removal(guest, [notes[0]])));
  assert.deepEqual(kept(), [notes[0].id]);
  const pasted = await accepted(guest.edit(row(visitorEditLimit, 600).map(create)));
  const emptied = await accepted(guest.history('undo', pasted.history.undo));
  assert.deepEqual(kept(), [notes[0].id]);
  await accepted(guest.history('redo', emptied.history.redo));
  assert.equal((await scene()).objects.length, notes.length - 1 + visitorEditLimit);
  assert.ok(last.history.undo);
  assert.equal(await current(notes[0].id), undefined);
  assert.ok(await update(notes[1], { x: 5 }));
});

test('members receive a guest’s text with its format, and a detached line, without reading the board again', async t => {
  const note = sticky(0, 0);
  const shape = { id: randomUUID(), type: 'rect', x: 300, y: 0, w: 200, h: 120, text: 'Forme', fill: '#ffffff' };
  const line = { id: randomUUID(), type: 'connector', x: 160, y: 80, w: 140, h: 20, fromId: note.id, toId: shape.id, color: '#223344' };
  const { guest, server, owner, boardId, update } = await workshop(t, [note, shape, line]);
  const rich = await server.member(owner, boardId, '&richText=1&richTextLists=1&richTextLinks=1&richTextShapeLabels=1&richCopy=1');
  const plain = await server.member(owner, boardId);
  const write = async (object, text, bold) => ({ kind: 'text', objectId: object.id, createdRevision: await guest.generation(object.id),
    expected: { text: object.text, format: null }, text, format: { version: 1, label: { basis: text, runs: [{ start: 0, end: bold, bold: true }] } } });
  await accepted(guest.edit([await write(note, 'Idée claire', 4), await write(shape, 'Forme ronde', 5), create(sticky(600, 0))]));
  const styled = await rich.next(({ type, operations }) => type === 'ops' && operations.length === 3);
  const formats = new Map(styled.operations.filter(({ textFormat }) => textFormat).map(({ op, textFormat }) => [op.objectId, textFormat.label.runs]));
  assert.deepEqual([...formats], [[note.id, [{ start: 0, end: 4, bold: true }]], [shape.id, [{ start: 0, end: 5, bold: true }]]]);
  assert.equal(JSON.stringify(styled).includes('visitorText'), false);
  await accepted(guest.edit([await update(line, { fromId: null })]));
  await rich.next(({ operations }) => operations?.some(({ op }) => op.patch?.fromId === null));
  await plain.next(({ operations }) => operations?.some(({ op }) => op.patch?.fromId === null));
  for (const { frames } of [rich, plain]) assert.equal(frames.filter(({ type }) => type === 'snapshot').length, 1, 'une seule lecture complète, à l’arrivée');
});

test('a board stops growing through a link before its guests can no longer open it, and leaves them room to undo', { timeout: 60_000 }, async t => {
  const pictures = Array.from({ length: 16 }, (_, index) => picture(749_000, index * 100));
  const [note, ...papers] = row(101, 300);
  const { guest, scene, server, link, update, boardId } = await workshop(t, [...pictures, note, ...papers]);
  const database = server.database();
  t.after(() => database.close());
  const room = () => visitorBoardLimits.added.bytes
    - database.prepare('SELECT sum(octet_length(payload)) AS bytes FROM board_objects WHERE board_id = ? AND deleted = 0').get(boardId).bytes;
  // Onze mébioctets et demi : il reste de la place pour un trait, pas pour deux envois.
  await accepted(guest.edit([create(stroke())]));
  await refused(scene, () => guest.edit([create(stroke()), create(stroke()), create(stroke())]), 'visitor_board_full', 'traits');
  const generations = new Map((await guest.read()).contribution.edits.objects);
  const texts = (count, length) => papers.slice(0, count).map(({ id, text }) => ({ kind: 'text', objectId: id, createdRevision: generations.get(id),
    expected: { text, format: null }, text: 'a'.repeat(length), format: null }));
  assert.ok(room() < 800_000, 'cent longs textes ne tiennent plus');
  await refused(scene, () => guest.edit(texts(100, 8_000)), 'visitor_board_full', 'textes');
  while (room() > 7_000) await accepted(guest.edit([create(sticky(0, 1_200, { text: 'a'.repeat(Math.min(8_000, room() - 3_000)) }))]));
  const { w, h, ...earlier } = sticky(0, 900);
  await refused(scene, () => guest.post({ id: randomUUID(), kind: 'create', object: { ...earlier, w, h, text: 'a'.repeat(8_000) } }), 'visitor_board_full', 'ancienne commande, création');
  await refused(scene, async () => guest.post({ id: randomUUID(), kind: 'update', objectId: papers[99].id, expectedCreatedRevision: generations.get(papers[99].id),
    expected: { text: papers[99].text }, patch: { text: 'a'.repeat(8_190) } }), 'visitor_board_full', 'ancienne commande, texte');
  // Déplacer, colorer et supprimer restent possibles ; la place rendue sert à nouveau.
  await accepted(guest.edit([await update(note, { x: 40, color: '#8ce99a' })]));
  const removed = await accepted(guest.edit(await removal(guest, pictures.slice(0, 5))));
  const peer = await server.guest(link);
  for (let index = 0; index < 5; index++) await accepted(peer.edit([create(picture(740_000))]));
  // Rétablir cinq images ferait passer le tableau au-delà de ce qu’un visiteur peut ouvrir : le geste attend, il n’est pas perdu.
  await refused(scene, () => guest.history('undo', removed.history.undo), 'visitor_board_full', 'reprise');
  const { contribution } = await guest.read();
  assert.equal(contribution.edits.history.undo, removed.history.undo);
  const theirs = (await peer.read()).objects.filter(({ type, id }) => type === 'image' && !pictures.some(own => own.id === id));
  await accepted(peer.edit(await removal(peer, theirs)));
  await accepted(guest.history('undo', removed.history.undo));
  assert.equal((await scene()).objects.filter(({ type }) => type === 'image').length, pictures.length);
});

test('a guest adds no object beyond the size a version can keep', { timeout: 60_000 }, async t => {
  const notes = Array.from({ length: visitorBoardLimits.added.objects - 1 }, (_, index) => ({ id: randomUUID(), type: 'rect', x: index % 100 * 20, y: Math.floor(index / 100) * 20, w: 10, h: 10, text: '' }));
  const { guest, scene } = await workshop(t, notes);
  await refused(scene, () => guest.edit(row(2, -400).map(create)), 'visitor_board_full');
  await accepted(guest.edit(row(1, -400).map(create)));
  await refused(scene, () => guest.edit(row(1, -800).map(create)), 'visitor_board_full');
});

test('a large grouped gesture reads the board once, whatever its size', { timeout: 60_000 }, async t => {
  const shapes = Array.from({ length: 5_000 }, (_, index) => ({ id: randomUUID(), type: 'rect', x: index % 100 * 20, y: Math.floor(index / 100) * 20, w: 10, h: 10,
    text: 'Texte ordinaire '.repeat(120) }));
  const { guest, scene } = await workshop(t, shapes);
  const groupId = randomUUID();
  // Chaque envoi doit répondre dans le délai de l’outil d’essai ; relire le tableau pour chaque objet n’y tiendrait pas.
  const pasted = await accepted(guest.edit(row(visitorEditLimit, -400, { groupId }).map(create)));
  assert.equal((await scene()).objects.filter(object => object.groupId === groupId).length, visitorEditLimit);
  await accepted(guest.edit(await removal(guest, shapes.slice(0, visitorRemovalLimit))));
  assert.ok(pasted.history.undo);
});

test('the history of a guest drops whole gestures, never a part of one', { timeout: 60_000 }, async t => {
  const { guest, scene } = await workshop(t);
  const size = 150;
  let head;
  for (let gesture = 0; gesture < 8; gesture++) head = (await accepted(guest.edit(row(size, gesture * 200).map(create)))).history.undo;
  let undone = 0;
  while (head) {
    head = (await accepted(guest.history('undo', head))).history.undo;
    undone++;
  }
  assert.equal(undone, 7);
  assert.equal((await scene()).objects.length, size);
});

test('images and objects count one by one in the rate of an address, and a refusal says how long to wait', async t => {
  let time = 1_000;
  const limit = createVisitorRateLimits({ now: () => time });
  limit('image', 'salle', 150);
  assert.throws(() => limit('image', 'salle', 51), { status: 429, retryAfter: 60 });
  limit('image', 'salle', 50);
  time += 45_000;
  assert.throws(() => limit('image', 'salle'), { status: 429, retryAfter: 15 });
  limit('image', 'autre salle');
  limit('object', 'salle', 200);
  limit.charge('object', 'salle', 11_800);
  assert.throws(() => limit('object', 'salle'), { status: 429 });
  time += 60_000;
  limit('object', 'salle');

  const { guest, scene } = await workshop(t);
  const small = Array.from({ length: visitorEditLimit }, (_, index) => create({ id: randomUUID(), type: 'image', x: index * 80, y: 0, w: 72, h: 72, text: '', url: pixel }));
  await accepted(guest.edit(small));
  const { revision } = await scene();
  const next = await guest.edit([create({ id: randomUUID(), type: 'image', x: 0, y: 200, w: 72, h: 72, text: '', url: pixel })]);
  assert.equal(next.status, 429);
  assert.ok(Number(next.headers['retry-after']) > 0 && Number(next.headers['retry-after']) <= 60);
  assert.equal((await scene()).revision, revision);
  await accepted(guest.edit([create(sticky(0, 400))]));
});

test('what a link records is counted from its journal and stops at its limit', async t => {
  const { guest, server, link, owner, boardId } = await workshop(t);
  await accepted(guest.edit([create(sticky(0, 0)), create(sticky(200, 0))]));
  const database = server.database();
  t.after(() => database.close());
  const { bytes } = database.prepare('SELECT sum(octet_length(payload)) AS bytes FROM board_visitor_operations WHERE board_id = ?').get(boardId);
  assert.ok(bytes > 400 && bytes < visitorLinkByteLimit);
  const usage = createVisitorLinkUsage(database, { limit: bytes + 100 });
  usage.spend(link.id, 60);
  assert.throws(() => usage.spend(link.id, 41), { status: 409, code: 'visitor_link_full' });
  usage.spend(link.id, 40);
  // Un nouveau lien repart de zéro : il ne porte pas ce que l’ancien a écrit.
  await accepted(server.call(`/api/boards/${boardId}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' }));
  const renewed = await server.link(owner, boardId);
  createVisitorLinkUsage(database, { limit: 100 }).spend(renewed.id, 100);
});
