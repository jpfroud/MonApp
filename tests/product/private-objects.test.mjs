import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packPrivateNote, privateNoteText, unpackPrivateNote } from '../../server/private-note-style.mjs';
import { coarseObject, drawnAgain, packPrivateObject, privateObjectInput, privateSize, unpackPrivateObject } from '../../server/private-object-style.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const secret = 'Budget réduit de moitié';
const objects = {
  texte: { type: 'text', w: 263, h: 41, fontSize: 38, fontWeight: 'bold', color: '#d9413b' },
  forme: { type: 'rect', w: 187, h: 93, shape: 'diamond', fill: '#ffe08a', stroke: '#33404b', strokeWidth: 2, textAlign: 'center' },
  fleche: { type: 'arrow', w: 143, h: 0, color: '#33404b', lineEndArrow: 'arrow', points: [{ x: 143, y: 0 }, { x: 0, y: 0 }] },
  trace: { type: 'pen', w: 77, h: 31, color: '#7b52d3', strokeWidth: 4, points: [{ x: 0, y: 31 }, { x: 40, y: 0 }, { x: 77, y: 12 }] },
};

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const sockets = [];
  t.after(async () => { await Promise.all(sockets.map(live => live.close())); await app.close(); await database.close(); });
  const [owner, author, viewer] = await Promise.all(['Nour', 'Zélie', 'Camille'].map(name => account(app.url, name)));
  const send = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id } });
  const { board } = (await send(owner, '/api/boards', 'POST', { name: 'Atelier' })).data;
  const path = `/api/boards/${board.id}`;
  for (const [user, role] of [[author, 'editor'], [viewer, 'viewer']]) assert.equal((await send(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  return {
    owner, author, viewer, path, send,
    round: (user, body) => send(user, `${path}/private-workshop`, body ? 'POST' : 'GET', body),
    async listen(user) {
      const live = connectBoard(app.url, board.id, user.cookie);
      sockets.push(live);
      const frames = [];
      live.socket.on('message', raw => frames.push(raw.toString()));
      await live.open;
      return { live, frames, draftScope: (await live.next(({ type }) => type === 'snapshot')).draftScope };
    },
  };
}
const start = (options = {}) => ({ action: 'start', anonymous: true, allowOthersToClose: false, ...options });
const save = (roundId, noteId, object, text = '', place = {}) => ({ action: 'save-note', roundId, noteId, text, x: 101, y: 203, object, ...place });

test('a private object survives storage, stays readable as a note for the previous image, and cannot be forged', () => {
  for (const object of Object.values(objects)) {
    const stored = packPrivateObject(secret, privateObjectInput(object));
    const read = unpackPrivateObject(stored);
    assert.equal(read.text, secret);
    const { points, ...fields } = object;
    const { points: kept, ...known } = read.object;
    assert.deepEqual(known, fields);
    assert.equal(kept?.length, points?.length);
    points?.forEach((point, index) => { for (const axis of ['x', 'y']) assert.ok(Math.abs(point[axis] - kept[index][axis]) < 0.02); });
    // L’image précédente lit un post-it : le texte, précédé de signes sans dessin, et une taille admise.
    const old = unpackPrivateNote(stored);
    assert.match(old.text.slice(0, old.text.indexOf(secret)), /^\p{Default_Ignorable_Code_Point}+$/u);
    assert.ok(old.text.endsWith(secret) && old.style.h >= 16 && old.style.w <= 2000);
    // Et ce qu’elle renverrait au serveur redevient le texte seul.
    assert.equal(privateNoteText(old.text), secret);
  }
  // Le tracé le plus long tient dans la limite de texte de l’image précédente.
  const long = { ...objects.trace, points: Array.from({ length: 700 }, (_, index) => ({ x: index % 77, y: index % 31 })) };
  assert.ok(packPrivateObject('é'.repeat(1000), privateObjectInput(long)).length <= 8192);

  const tags = value => Array.from(value, sign => String.fromCodePoint(0xe0000 + sign.charCodeAt(0))).join('');
  const forged = `\u{e0001}${tags('{"type":"image","w":1,"h":1,"url":"x"}')}\u{e007f}\u{e007f}Faux`;
  assert.deepEqual(unpackPrivateObject(packPrivateNote(privateNoteText(forged), { w: 160, h: 160, color: '#fff1a5', round: false })).text, 'Faux');
  // Resté en base sans passer par ce filtre, il se lit encore comme un post-it.
  assert.equal(unpackPrivateObject(forged).object, undefined);

  for (const wrong of [null, {}, { ...objects.texte, linkUrl: 'https://exemple.test/' }, { ...objects.forme, locked: true }, { ...objects.forme, groupId: 'g' },
    { ...objects.fleche, fromId: 'a' }, { ...objects.fleche, points: undefined }, { ...objects.trace, points: [{ x: 0, y: 0 }] },
    { ...objects.trace, points: [{ x: 0, y: 0 }, { x: 900, y: 0 }] }, { ...objects.forme, points: objects.trace.points },
    { ...long, points: [...long.points, { x: 0, y: 0 }] }, { type: 'image', w: 10, h: 10, url: 'x' }, { type: 'sticky', w: 160, h: 160 }]) {
    assert.throws(() => privateObjectInput(wrong), undefined, JSON.stringify(wrong)?.slice(0, 80));
  }
});

test('texts, shapes and strokes placed during a round reach nobody before the reveal, then join the board as they are', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const others = await Promise.all([f.listen(f.owner), f.listen(f.viewer)]);
  const { round } = (await f.round(f.owner, start({ anonymous: false }))).data;
  for (const [id, object] of Object.entries(objects)) {
    const saved = await f.round(f.author, save(round.id, id, object, ['texte', 'forme'].includes(id) ? secret : ''));
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(saved.data.objects, true);
    assert.equal(saved.data.notes.at(-1).object.type, object.type);
  }
  for (const user of [f.owner, f.viewer]) {
    const { data } = await f.round(user);
    assert.deepEqual(data.notes, []);
    // Une place et une taille arrondies : ni type, ni texte, ni couleur, ni nombre de points.
    assert.equal(data.outlines.length, 4);
    for (const outline of data.outlines) {
      assert.deepEqual(Object.keys(outline).sort(), ['h', 'w', 'x', 'y']);
      assert.ok(Object.values(outline).every(value => value % 10 === 0));
    }
    assert.doesNotMatch(JSON.stringify(data), /diamond|arrow|pen|7b52d3|Budget/u);
    assert.deepEqual((await f.send(user, f.path)).data.objects, []);
  }
  assert.ok(others.every(({ frames }) => frames.every(frame => !frame.includes(secret) && !frame.includes('diamond'))));

  // Une page restée ouverte prend l’objet pour un post-it : elle en change le texte, jamais la nature.
  const older = await f.round(f.author, { action: 'save-note', roundId: round.id, noteId: 'forme', text: 'Corrigé', x: 101, y: 203, style: { w: 160, h: 160, color: '#fff1a5', round: false } });
  assert.deepEqual([older.data.notes[1].text, older.data.notes[1].object.shape], ['Corrigé', 'diamond']);
  // Un texte resté vide ne rejoint pas le tableau.
  assert.equal((await f.round(f.author, save(round.id, 'vide', objects.texte, '  '))).status, 200);

  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  const shown = (await f.send(f.viewer, f.path)).data.objects;
  assert.deepEqual(shown.map(({ type }) => type).sort(), ['arrow', 'pen', 'rect', 'text']);
  // Dessinés au même endroit, ils y restent : seuls les post-it s’écartent les uns des autres.
  assert.ok(shown.every(({ x, y }) => x === 101 && y === 203));
  assert.deepEqual(shown.find(({ type }) => type === 'rect'), { ...objects.forme, id: shown.find(({ type }) => type === 'rect').id, x: 101, y: 203, text: 'Corrigé' });
});

test('without authors, a drawing keeps its shape but not the exact measures that would tell the zoom of its author', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { round } = (await f.round(f.owner, start())).data;
  assert.equal((await f.round(f.author, save(round.id, 'texte', objects.texte, 'Dessus'))).status, 200);
  assert.equal((await f.round(f.author, save(round.id, 'forme', objects.forme))).status, 200);
  assert.equal((await f.round(f.author, save(round.id, 'trace', objects.trace, '', { x: 604, y: 996 }))).status, 200);
  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  const shown = (await f.send(f.viewer, f.path)).data.objects;
  for (const { x, y, w, h } of shown) assert.ok([x, y, w, h].every(value => value % 10 === 0));
  const { points, w, h } = shown.find(({ type }) => type === 'pen');
  assert.deepEqual([w, h, points[0], points.at(-1).x], [80, 40, { x: 0, y: 40 }, 80]);
  assert.ok(points.some(({ y }) => y <= 2), 'le sommet du tracé reste en haut');
  const history = await f.send(f.owner, `${f.path}/history`);
  assert.doesNotMatch(JSON.stringify(history.data), /Zélie/u);
});

test('the published points no longer follow the pixels of their author', () => {
  const steps = zoom => {
    const pixels = Array.from({ length: 300 }, (_, index) => ({ x: index * 2 / zoom, y: Math.round(60 + 60 * Math.sin(index / 20)) / zoom }));
    const w = Math.ceil(pixels.at(-1).x) + 1, h = Math.ceil(120 / zoom) + 1;
    const { points } = coarseObject(privateObjectInput({ type: 'pen', w, h, points: pixels.map(({ x, y }) => ({ x: x + 0.4375, y: y + 0.4375 })) }), 10);
    assert.ok(points.length <= 700);
    // Une valeur arrondie à l’unité, ou un quart entre deux : rien qui dépende du zoom ni du défilement.
    assert.ok(points.every(({ x, y }) => Number.isInteger(x * 4) && Number.isInteger(y * 4) && x >= 0 && y >= 0));
    return points;
  };
  for (const zoom of [0.73, 1.37]) assert.ok(steps(zoom).length > 100);
  const line = coarseObject(privateObjectInput({ type: 'line', w: 143, h: 1, points: [{ x: 142.6, y: 0.3 }, { x: 0.4, y: 0.9 }] }), 10);
  assert.deepEqual(line.points, [{ x: 150, y: 0 }, { x: 0, y: 10 }]);
});

test('the outline of a long drawing is read without its path, and a resize is not a new drawing', () => {
  const long = privateObjectInput({ ...objects.trace, points: Array.from({ length: 700 }, (_, index) => ({ x: index % 77, y: index % 31 })) });
  const stored = packPrivateObject('', long);
  assert.deepEqual(privateSize(stored.slice(0, 1500)), { w: 77, h: 31 });
  const doubled = { ...objects.trace, w: 154, h: 62, points: objects.trace.points.map(({ x, y }) => ({ x: x * 2, y: y * 2 })) };
  assert.equal(drawnAgain(objects.trace, doubled), false);
  assert.equal(drawnAgain(objects.trace, { ...objects.trace, points: [{ x: 0, y: 0 }, { x: 40, y: 31 }, { x: 77, y: 12 }] }), true);
  // Des moitiés de caractère imbriquées ne font pas tourner le nettoyage : trop long, le texte est rendu tel quel, puis refusé.
  const nested = '\udb40'.repeat(8000) + '\udc01'.repeat(8000);
  assert.equal(privateNoteText(nested), nested);
});

test('a removed identifier never shows another drawing during a round, and an anonymous text keeps its secret when corrected', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const { live } = await f.listen(f.author);
  const operate = async (kind, body) => {
    const id = `op-${Math.random().toString(36).slice(2)}`;
    live.send({ type: 'op', op: { id, kind, ...body } });
    return live.next(message => message.op?.id === id || message.opId === id);
  };
  const shape = { id: 'ancien', x: 0, y: 0, ...objects.forme };
  assert.equal((await operate('create', { object: shape })).type, 'op');
  assert.equal((await operate('delete', { objectId: 'ancien' })).type, 'op');
  const { round } = (await f.round(f.owner, start())).data;
  assert.equal((await operate('create', { object: { ...objects.trace, id: 'ancien', x: 0, y: 0 } })).code, 'text_private_workshop');
  assert.equal((await operate('create', { object: shape })).type, 'op', 'annuler un retrait reste permis');

  assert.equal((await f.round(f.author, save(round.id, 'texte', objects.texte, secret))).status, 200);
  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  const text = (await f.send(f.viewer, f.path)).data.objects.find(({ type }) => type === 'text');
  assert.equal((await operate('update', { objectId: text.id, patch: { text: 'Corrigé' } })).type, 'op');
  const editors = await f.send(f.viewer, `${f.path}/note-last-editors`);
  assert.doesNotMatch(JSON.stringify(editors.data), /Zélie/u);
});

test('each private object asks for its own tool, and a tool removed during the round never blocks the reveal', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const { draftScope } = await f.listen(f.owner);
  const { round } = (await f.round(f.owner, start())).data;
  assert.equal((await f.round(f.author, save(round.id, 'trace', objects.trace))).status, 200);
  assert.equal((await f.round(f.author, save(round.id, 'forme', objects.forme))).status, 200);
  const limited = await f.send(f.owner, `${f.path}/workshop/tools?participantTools=1`, 'PATCH', { expectedVersion: 0, draftScope, active: true, hidden: ['shapes', 'drawing'] });
  assert.equal(limited.status, 200, JSON.stringify(limited.data));
  // Déplacer ou agrandir son dessin reste permis ; en tracer un autre à sa place demande l’outil.
  const doubled = { ...objects.trace, w: 154, h: 62, points: objects.trace.points.map(({ x, y }) => ({ x: x * 2, y: y * 2 })) };
  assert.equal((await f.round(f.author, save(round.id, 'trace', doubled, '', { x: 300 }))).status, 200);
  assert.equal((await f.round(f.author, save(round.id, 'trace', { ...doubled, points: [...doubled.points].reverse().map(({ x, y }) => ({ x, y: 62 - y })) }))).data.code, 'workshop_tool_restricted');
  for (const id of ['trace', 'forme', 'fleche']) {
    const refused = await f.round(f.author, save(round.id, `${id}-2`, objects[id]));
    assert.deepEqual([refused.status, refused.data.code], [403, 'workshop_tool_restricted'], id);
  }
  const disguised = await f.round(f.author, save(round.id, 'texte', objects.texte, 'Titre'));
  assert.equal(disguised.status, 200);
  assert.equal((await f.round(f.author, save(round.id, 'texte', objects.forme, 'Titre'))).status, 403, 'changer de type demande aussi l’outil');
  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  assert.equal((await f.send(f.viewer, f.path)).data.objects.length, 3);
});
