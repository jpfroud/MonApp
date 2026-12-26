import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { joinSavedHighlights, projectEditableLabelFormat, withRichTextHighlights } from '../../server/board-rich-text.mjs';
import { accepted, covers, sticky, visitorServer } from '../support/visitor-guests.mjs';

const yellow = '#ffe45c';
const features = '&richText=1&richTextLists=1&richTextLinks=1&richTextShapeLabels=1&richCopy=1&richTextHighlights=1';
const marked = (basis, more) => ({ version: 1, label: { basis, runs: [{ start: 0, end: basis.length, ...more, highlight: yellow }] } });

async function fixture(t, objects) {
  const server = await visitorServer(t);
  const owner = await server.account('Camille');
  const boardId = await server.board(owner, 'Surlignage privé', objects);
  const send = async (live, note, seen, textFormat) => {
    const { revision } = await server.scene(owner, boardId);
    const op = { id: randomUUID(), kind: 'update', objectId: note.id, observedRevision: revision, expectedText: note.text, expectedTextFormat: seen, patch: {}, textFormat };
    live.send({ type: 'op-rich-text', draftScope: live.draftScope, op });
    return live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
  };
  const count = pattern => {
    const db = server.database();
    try { return db.prepare('SELECT count(*) AS n FROM board_objects WHERE id LIKE ?').get(pattern).n; } finally { db.close(); }
  };
  return { server, owner, boardId, path: `/api/boards/${boardId}`, send, count, join: user => server.member(user ?? owner, boardId, features) };
}

test('un simple lecteur ne reçoit ni le texte, ni l’identifiant, ni les plages d’un passage que le plan masque', async t => {
  const zone = { id: randomUUID(), type: 'frame', x: 1000, y: 0, w: 640, h: 400, text: 'Suite' };
  const secret = sticky(1040, 80, { text: 'Montant réservé', frameParentId: zone.id });
  const open = sticky(0, 0, { text: 'Contexte' });
  const f = await fixture(t, [zone, secret, open]);
  const live = await f.join();
  for (const note of [secret, open]) assert.equal((await f.send(live, note, null, marked(note.text))).type, 'op');
  const cover = covers(f);
  await cover.pin(zone);
  await cover.turn('hide', zone);
  const guest = await f.server.guest(await f.server.link(f.owner, f.boardId, null), { contributes: false });
  const seen = await guest.read();
  assert.deepEqual(seen.textHighlights, [{ objectId: open.id, marks: [{ start: 0, end: open.text.length, highlight: yellow }] }]);
  assert.ok(!JSON.stringify(seen).includes(secret.id));
  await cover.turn('reveal', zone);
  assert.deepEqual((await guest.read()).textHighlights.map(({ objectId }) => objectId).sort(), [secret.id, open.id].sort());
});

test('pendant un temps privé, personne ne surligne un texte commun et rien de neuf ne part', async t => {
  const note = sticky(0, 0, { text: 'Commun' });
  const f = await fixture(t, [note]);
  const link = await f.server.link(f.owner, f.boardId);
  const [writer, other, guest] = [await f.join(), await f.join(), await f.server.guest(link)];
  const started = await f.server.call(`${f.path}/private-workshop`, { ...f.owner, method: 'POST', body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.equal((await f.send(writer, note, null, marked(note.text))).type, 'error');
  assert.equal(f.count(':highlight:%'), 0);
  assert.doesNotMatch(JSON.stringify([other.frames, await guest.read()]), new RegExp(yellow, 'u'));
});

test('une copie liée montre le surlignage à qui lit l’original, jamais après la perte de cet accès ni à une page d’avant', async t => {
  const note = sticky(0, 0, { text: 'Origine' });
  const f = await fixture(t, [note]);
  assert.equal((await f.send(await f.join(), note, null, marked(note.text, { bold: true }))).type, 'op');
  const { server, owner } = f;
  const reader = await server.account('Noa');
  const target = await server.board(owner, 'Destination');
  for (const id of [f.boardId, target]) {
    const { data } = await server.call(`/api/boards/${id}/invite`, { ...owner, method: 'POST', body: { role: 'viewer' } });
    assert.equal((await server.call('/api/invites/redeem', { ...reader, method: 'POST', body: { token: data.token } })).status, 200);
  }
  const copies = `/api/boards/${target}/synced-copies`;
  const { draftScope } = await server.scene(owner, target);
  const linked = await server.call(copies, { ...owner, method: 'POST', body: { id: randomUUID(), sourceBoardId: f.boardId, sourceObjectId: note.id, draftScope, x: 0, y: 0 } });
  assert.equal(linked.status, 201, JSON.stringify(linked.data));
  const read = (highlights, tag) => server.call(copies, { ...reader, headers: { 'X-Canevif-Projection': 'compact', 'X-Canevif-Frame-Projection': '9', 'X-Canevif-Synced-Text-Formats': '1',
    ...(highlights && { 'X-Canevif-Text-Highlights': '1' }), ...(tag && { 'If-None-Match': tag }) } });
  const full = await read(true);
  assert.match(JSON.stringify(full.data), new RegExp(yellow, 'u'));
  assert.equal((await read(true, full.headers.etag)).status, 304);
  const older = await read(false, full.headers.etag);
  assert.equal(older.status, 200);
  assert.doesNotMatch(JSON.stringify(older.data), /highlight/u);
  assert.match(JSON.stringify(older.data), /"bold":true/u);
  assert.equal((await server.call(`${f.path}/membership`, { ...reader, method: 'DELETE' })).status, 200);
  const lost = await read(true);
  assert.equal(lost.status, 200);
  assert.doesNotMatch(JSON.stringify(lost.data), new RegExp(`${yellow}|Origine`, 'u'));
});

test('le surlignage d’un objet supprimé disparaît avec sa copie de secours', async t => {
  const notes = [sticky(0, 0), sticky(300, 0)];
  const f = await fixture(t, notes);
  const live = await f.join();
  for (const note of notes) await f.send(live, note, null, marked(note.text));
  const guest = await f.server.guest(await f.server.link(f.owner, f.boardId));
  await accepted(guest.edit([{ kind: 'delete', objectId: notes[0].id, createdRevision: await guest.generation(notes[0].id) }]));
  assert.equal(f.count(`:highlight:${notes[0].id}`), 1);
  const db = f.server.database();
  try { db.exec('UPDATE board_object_preimages SET expires_at = 1'); } finally { db.close(); }
  // Une version enregistrée fait le même ménage que l’expiration.
  const { createStore } = await import('../../server/store.mjs');
  const file = (() => { const base = f.server.database(); try { return base.prepare('PRAGMA database_list').get().file; } finally { base.close(); } })();
  const store = createStore(file);
  try { store.pruneDeletedObjects(); } finally { store.close(); }
  assert.deepEqual([f.count(`:highlight:${notes[0].id}`), f.count(`:highlight:${notes[1].id}`)], [0, 1]);
});

test('la réunion rapide d’une lecture rend exactement le format qu’une écriture aurait validé', () => {
  const text = 'e\u0301t 👩‍💻 un deux trois quatre';
  const base = { version: 1, label: { basis: text, defaults: { family: 'serif' }, runs: [{ start: 0, end: 3, bold: true }, { start: 9, end: 14, bold: true, color: '#112233', link: 'https://links.example.test/' }] } };
  const marks = [{ start: 2, end: 11, highlight: yellow }, { start: 12, end: 16, highlight: '#a8ec9c' }];
  for (const format of [base, null, { version: 1, label: { basis: text, defaults: { family: 'mono' } } }]) {
    const joined = joinSavedHighlights(format, marks, text);
    assert.equal(JSON.stringify(joined), JSON.stringify(withRichTextHighlights(format, marks, text)));
    assert.equal(JSON.stringify(projectEditableLabelFormat(joined, { highlights: false })), JSON.stringify(format));
  }
  const many = Array.from({ length: 65 }, (_, index) => ({ start: index * 2, end: index * 2 + 1, highlight: yellow }));
  const long = 'a'.repeat(200);
  const alternate = { version: 1, label: { basis: long, runs: many.map(({ start }) => ({ start: start + 1, end: start + 2, bold: true })) } };
  assert.equal(joinSavedHighlights(alternate, many, long), alternate);
});
