import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { readingWeight, visitorBoardLimits, visitorEditLimit } from '../../server/visitor-board-edits.mjs';
import { visitorRemovalLimit } from '../../server/visitor-edit-fields.mjs';
import { createVisitorLinkUsage, visitorLinkByteLimit } from '../../server/visitor-link-usage.mjs';
import { runTransaction } from '../../server/database.mjs';
import { createVisitorRateLimits } from '../../server/visitor-links.mjs';
import { memoryLimits } from '../support/shared-state.mjs';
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
  const pictures = Array.from({ length: 18 }, (_, index) => picture(749_000, index * 100));
  const [note, ...papers] = row(101, 300);
  const { guest, scene, server, link, update, boardId } = await workshop(t, [...pictures, note, ...papers]);
  const database = server.database();
  t.after(() => database.close());
  const room = () => visitorBoardLimits.added.bytes - readingWeight(database)(boardId).bytes;
  // Treize mébioctets : il reste de la place pour un trait, pas pour trois.
  await accepted(guest.edit([create(stroke())]));
  await refused(scene, () => guest.edit([create(stroke()), create(stroke()), create(stroke())]), 'visitor_board_full', 'traits');
  const generations = new Map((await guest.read()).contribution.edits.objects);
  const texts = (count, length) => papers.slice(0, count).map(({ id, text }) => ({ kind: 'text', objectId: id, createdRevision: generations.get(id),
    expected: { text, format: null }, text: 'a'.repeat(length), format: null }));
  assert.ok(room() < 800_000, 'cent longs textes ne tiennent plus');
  await refused(scene, () => guest.edit(texts(100, 8_000)), 'visitor_board_full', 'textes');
  while (room() > 7_000) await accepted(guest.edit([create(sticky(0, 1_200, { text: 'a'.repeat(Math.min(8_000, room() - 4_000)) }))]));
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

  // Même un peu à la fois, des annulations ne referment pas le tableau : mille signes retirés vingt fois, puis de quoi le remplir.
  const weighed = () => readingWeight(database)(boardId).bytes;
  const long = (await scene()).objects.filter(({ type, text }) => type === 'sticky' && text.length > 7_000);
  const shortened = long.slice(0, 20);
  const born = new Map((await guest.read()).contribution.edits.objects);
  const cuts = [];
  for (const { id, text } of shortened) cuts.push(await accepted(guest.edit([{ kind: 'text', objectId: id, createdRevision: born.get(id),
    expected: { text, format: null }, text: text.slice(1_000), format: null }])));
  const gap = visitorBoardLimits.restored.bytes - visitorBoardLimits.added.bytes;
  const before = weighed();
  const spare = long.slice(20);
  const each = spare.reduce((sum, { text }) => sum + text.length, 0) / spare.length + 700;
  const cleared = await accepted(guest.edit(await removal(guest, [...pictures.slice(0, 2), ...spare.slice(0, Math.ceil((gap - 2 * 749_000) / each))])));
  const target = visitorBoardLimits.restored.bytes - (before - weighed()) - 5_500;
  assert.ok(target <= visitorBoardLimits.added.bytes, 'l’autre visite peut remplir jusque-là');
  await accepted(peer.edit([create(picture(700_000))]));
  await accepted(peer.edit([create(picture(700_000))]));
  while (target - weighed() > 9_000) await accepted(peer.edit([create(sticky(0, 2_000, { text: 'b'.repeat(8_000) }))]));
  await accepted(peer.edit([create(sticky(0, 2_000, { text: 'b'.repeat(Math.max(1, target - weighed() - 700)) }))]));
  await accepted(guest.history('undo', cleared.history.undo));
  let undone = 0;
  let answer;
  while ((answer = await guest.history('undo', cuts[19 - undone].history.undo)).status === 200) undone++;
  assert.equal(answer.data.code, 'visitor_board_full');
  assert.ok(undone > 2 && undone < 12, `${undone} annulations`);
  assert.ok(weighed() <= visitorBoardLimits.restored.bytes);
  const full = await guest.read();
  assert.equal(full.contribution.edits.history.undo, cuts[19 - undone].history.undo, 'le geste refusé reste à reprendre');
  assert.equal(full.objects.length, (await scene()).objects.length);
});

/** Texte de 257 signes à 128 passages mis en forme : sa mise en forme pèse trente fois plus que lui. */
const styledText = 'ab'.repeat(128) + 'a';
const styledFormat = { version: 1, label: { basis: styledText, runs: Array.from({ length: 128 }, (_, index) => ({ start: index * 2, end: index * 2 + 1, bold: true, italic: true, underline: true, color: '#112233' })) } };

test('text styles count in the size of a board, which its guests can still open once it is full', { timeout: 60_000 }, async t => {
  const { guest, server, boardId } = await workshop(t);
  const { size: bytes } = new Blob([JSON.stringify(styledFormat)]);
  const each = Math.floor(900_000 / (bytes + 700));
  let sent = 0;
  let answer;
  do answer = await guest.edit(row(each, ++sent * 200, { text: styledText }).map(object => ({ ...create(object), format: styledFormat })));
  while (answer.status === 200 && sent < 40);
  assert.equal(answer.data.code, 'visitor_board_full', `${sent} envois`);
  assert.ok(sent > 10, 'la limite vient bien des mises en forme');
  const snapshot = await guest.read();
  assert.equal(snapshot.objects?.length, (sent - 1) * each);
  const database = server.database();
  t.after(() => database.close());
  // Colorer reste possible ; seules des mises en forme de plus sont refusées.
  const { objects: weighed } = readingWeight(database)(boardId);
  assert.equal(weighed, snapshot.objects.length);
  const [first] = snapshot.objects;
  await accepted(guest.edit([{ kind: 'update', objectId: first.id, createdRevision: snapshot.contribution.edits.objects.find(([id]) => id === first.id)[1], expected: { color: first.color }, patch: { color: '#8ce99a' } }]));
});

test('the size of a board covers all that a guest reads, permissions included, whatever the page asks for', async t => {
  const label = { version: 1, label: { basis: 'Idée', runs: [{ start: 0, end: 4, bold: true }] } };
  const everything = Object.fromEntries(['basic-shapes', 'connector-styles', 'connectors', 'free-text', 'free-text-style', 'note-comments', 'note-removal', 'pen', 'round-notes',
    'shape-colors', 'sticky-shape', 'sticky-shape-history', 'sticky-stroke', 'sticky-stroke-history', 'sticky-stroke-width', 'sticky-stroke-width-history', 'sticky-tags',
    'sticky-tags-history'].map(name => [`X-Canevif-Visitor-${name}`, '1']));
  for (const [identify, kind] of [[randomUUID, 'identifiants courts'], [() => `${randomUUID()}-${'i'.repeat(91)}`, 'identifiants longs']]) {
    const parts = Array.from({ length: 30 }, (_, index) => {
      const x = index * 200;
      const [note, paper] = [sticky(x, 0, { id: identify() }), sticky(x, 300, { id: identify(), tags: ['Priorité'], stroke: '#112233', strokeWidth: 2 })];
      return [note, paper, { id: identify(), type: 'text', x, y: 600, w: 160, h: 40, text: 'Idée' }, { id: identify(), type: 'rect', x, y: 900, w: 160, h: 90, text: 'Idée', fill: '#ffffff' },
        { id: identify(), type: 'ellipse', x, y: 1200, w: 160, h: 90, text: '' },
        { id: identify(), type: 'connector', x, y: 160, w: 10, h: 140, fromId: note.id, toId: paper.id, color: '#223344', linePattern: 'dashed' }];
    }).flat();
    const { guest, server, boardId } = await workshop(t, [], { v13Styles: true });
    await accepted(guest.edit(parts.map(object => ({ ...create(object), ...(['sticky', 'text', 'rect'].includes(object.type) && { format: label }) }))));
    const database = server.database();
    t.after(() => database.close());
    const { objects, bytes } = readingWeight(database)(boardId);
    assert.equal(objects, parts.length);
    for (const [headers, page] of [[{}, 'page actuelle'], [everything, 'page ancienne']]) {
      const { objects: contents, textFormats, contribution } = await guest.read(headers);
      assert.equal(contents.length, parts.length);
      const read = Buffer.byteLength(JSON.stringify([contents, textFormats, contribution]));
      assert.ok(read <= bytes, `${kind}, ${page} : ${read} octets lus, ${bytes} comptés`);
    }
  }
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
  const limits = memoryLimits(() => time);
  const limit = createVisitorRateLimits(limits, 'essai');
  // Une salle partage son adresse ; un jeton, un tableau intégré ou un compte garde la cadence ordinaire.
  const room = createVisitorRateLimits(limits, 'salle', { reads: 1_200 });
  await limit('read', 'jeton', 400);
  await assert.rejects(limit('read', 'jeton'), { status: 429 });
  await room('read', 'salle', 1_200);
  await assert.rejects(room('read', 'salle'), { status: 429 });
  await limit('image', 'salle', 150);
  await assert.rejects(limit('image', 'salle', 51), { status: 429, retryAfter: 60 });
  await limit('image', 'salle', 50);
  time += 45_000;
  await assert.rejects(limit('image', 'salle'), { status: 429, retryAfter: 15 });
  await limit('image', 'autre salle');
  await limit('object', 'salle', 200);
  limit.charge('object', 'salle', 11_800);
  limit.check('object', 'salle'); // Atteindre le plafond est permis ; un objet de plus, non.
  await assert.rejects(limit('object', 'salle'), { status: 429 });
  limit.charge('object', 'salle', 1);
  assert.throws(() => limit.check('object', 'salle'), { status: 429 }, 'su aussitôt, avant la réponse de la base');
  time += 60_000;
  await limit('object', 'salle');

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
  // Deux pods : chacun garde ce qu’il a lu, et relit ce que l’autre a ajouté.
  const [usage, elsewhere] = [0, 0].map(() => createVisitorLinkUsage(database, { limit: bytes + 100 }));
  const spend = (counter, ...sizes) => runTransaction(database, () => { for (const size of sizes) counter.spend(link.id, size); });
  // Une transaction annulée n’a rien enregistré : ce qu’elle comptait ne reste pas.
  assert.throws(() => spend(usage, 60, 41), { status: 409, code: 'visitor_link_full' });
  spend(usage, 60, 40);
  spend(elsewhere, 100);
  await accepted(guest.edit([create(sticky(400, 0))]));
  for (const counter of [usage, elsewhere]) assert.throws(() => spend(counter, 1), { status: 409, code: 'visitor_link_full' });
  // Un nouveau lien repart de zéro : il ne porte pas ce que l’ancien a écrit.
  await accepted(server.call(`/api/boards/${boardId}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' }));
  const renewed = await server.link(owner, boardId);
  const other = createVisitorLinkUsage(database, { limit: 100 });
  runTransaction(database, () => other.spend(renewed.id, 100));
});
