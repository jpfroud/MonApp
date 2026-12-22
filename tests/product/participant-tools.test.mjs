import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { blankBoardChart, encodeBoardChart } from '../../server/board-chart.mjs';
import { blankBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';
import { copyOperationId, copySourceId, creationTool, participantTools, repeatsObject } from '../../server/participant-tools.mjs';
import { decodePictogram } from '../../server/pictogram-png.mjs';
import { pictogramById, pictogramUrl } from '../../src/pictograms.ts';
import { boardObject, boardWithRoles, creation } from '../support/board-roles.mjs';

const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const otherPicture = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const icon = pictogramUrl(pictogramById('lightbulb') ?? pictogramById('lamp'), '#243e52');
const pen = { points: [{ x: 0, y: 0 }, { x: 200, y: 140 }], strokeWidth: 4 };
const samples = {
  sticky: [['sticky', { text: 'Idée' }]],
  text: [['text', { text: 'Titre' }]],
  shapes: [['rect'], ['ellipse'], ['line'], ['arrow'], ['connector']],
  icons: [['image', { url: icon }]],
  images: [['image', { url: picture }]],
  mindMaps: [['rect', { text: 'Idée centrale', mindMapParentId: null }]],
  tables: [['frame', { text: 'Zone' }], ['table', { text: 'A\tB\n1\t2' }]],
  drawing: [['pen', pen]],
  content: [['card', { text: 'Tâche' }], ['document', { text: encodeBoardDocument(blankBoardDocument()) }], ['code', { text: 'let a = 1' }],
    ['chart', { text: encodeBoardChart({ ...blankBoardChart(), kind: 'bar', title: 'Avis', rows: [{ label: 'Oui', value: 2 }] }) }]],
  import: [['video', { text: 'Extrait', attachmentId: null }]],
};
const sample = tool => boardObject(...samples[tool][0]);
const refusal = 'workshop_tool_restricted';

async function limited(t) {
  const f = await boardWithRoles(t);
  await f.designate(f.facilitator);
  const [owner, editor, facilitator] = [await f.open(f.owner), await f.open(f.editor), await f.open(f.facilitator)];
  let version = 0;
  const hide = async (hidden, active = true) => {
    const { status, data } = await f.call(f.owner, '/workshop/tools?participantTools=1', 'PATCH', {
      expectedVersion: version, draftScope: owner.scope, active, hidden });
    assert.equal(status, 200, data?.code);
    version = data.workshopTools.version;
    return data.workshopTools;
  };
  const accepts = async (live, op, message) => {
    const reply = await live.write(op);
    assert.equal(reply.type, 'op', `${message ?? op.object?.type} : ${reply.code}`);
  };
  const refuses = async (live, op, message) => assert.equal((await live.write(op)).code, refusal, message ?? op.object?.type);
  const batch = operations => {
    const [{ id }] = operations;
    editor.send({ type: 'op-batch-create', id, draftScope: editor.scope, operations });
    return editor.next(frame => frame.op?.id === id || (frame.id === id && frame.type === 'batch-error'), 5000);
  };
  return Object.assign(f, { batch, live: { owner, editor, facilitator }, hide, accepts, refuses, version: () => version });
}

test('every object of the bar belongs to one tool', () => {
  assert.deepEqual(Object.keys(samples), [...participantTools]);
  for (const [tool, objects] of Object.entries(samples)) {
    for (const [type, fields] of objects) {
      assert.equal(creationTool(boardObject(type, fields), decodePictogram), tool, type);
      assert.equal(creationTool(boardObject(type, fields)), tool, `${type}, sans relire le dessin`);
    }
  }
  // L’en-tête d’une icône ne suffit pas au serveur.
  const forged = boardObject('image', { url: `${icon.slice(0, 120)}${'A'.repeat(200)}` });
  assert.deepEqual([creationTool(forged), creationTool(forged, decodePictogram)], ['icons', 'images']);
  const id = randomUUID();
  assert.equal(copySourceId(copyOperationId('note-1', id)), 'note-1');
  assert.equal(copySourceId(id), undefined);
  assert.equal(copyOperationId('n'.repeat(128), id), id, 'un nom trop long redevient une création ordinaire');
  assert.equal(repeatsObject({ type: 'image', url: picture }, { type: 'image', url: otherPicture }), false);
  assert.equal(repeatsObject({ type: 'rect', mindMapParentId: null }, { type: 'rect' }), false);
});

test('each hidden tool is refused by the server, one by one', async t => {
  const f = await limited(t);
  for (const tool of participantTools) {
    const state = await f.hide([tool]);
    assert.deepEqual(state.hidden, [tool]);
    assert.deepEqual((await f.call(f.viewer, '/workshop/tools?participantTools=1')).data.workshopTools, state, 'même réglage pour tous');
    for (const [type, fields] of samples[tool]) await f.refuses(f.live.editor, creation(boardObject(type, fields)), `${tool} masqué, ${type} créé`);
    const others = Object.entries(samples).filter(([other]) => other !== tool).flatMap(([, objects]) => objects);
    assert.equal((await f.batch(others.map(([type, fields]) => creation(boardObject(type, fields))))).type, 'op', `seul ${tool} est masqué`);
    // Le propriétaire et les animateurs gardent tous les outils, et la seconde barrière se referme aussitôt.
    for (const live of [f.live.facilitator, f.live.owner]) await f.accepts(live, creation(sample(tool)), `${tool}, animateur`);
    assert.equal(f.db.prepare('SELECT active FROM board_workshop_tools WHERE board_id = ?').get(f.boardId).active, 1);
  }
  await f.hide(participantTools);
  for (const tool of participantTools) await f.refuses(f.live.editor, creation(sample(tool)), tool);
  await f.hide(participantTools, false);
  for (const tool of participantTools) await f.accepts(f.live.editor, creation(sample(tool)), `${tool}, limites arrêtées`);
});

test('losing the role puts the limits back at once', async t => {
  const f = await limited(t);
  await f.hide(['sticky']);
  await f.accepts(f.live.facilitator, creation(sample('sticky')));
  await f.designate(f.facilitator, false);
  await f.refuses(f.live.facilitator, creation(sample('sticky')));
  await f.designate(f.editor);
  await f.accepts(f.live.editor, creation(sample('sticky')));
});

test('converting an object or changing its image follows the same limits', async t => {
  const f = await limited(t);
  const [note, image] = [boardObject('sticky', { text: 'Idée' }), boardObject('image', { url: picture })];
  for (const object of [note, image]) await f.accepts(f.live.editor, creation(object));
  await f.hide(['shapes', 'images', 'text']);
  const update = (object, patch) => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch });
  await f.refuses(f.live.editor, update(image, { url: otherPicture }), 'autre image');
  for (const patch of [{ text: 'Idée relue' }, { x: 300, y: 40 }]) await f.accepts(f.live.editor, update(note, patch), 'un objet présent reste modifiable');
  await f.accepts(f.live.editor, update(image, { x: 12 }));
});

test('duplicating an object needs no tool, and gives no other one', async t => {
  const f = await limited(t);
  const originals = Object.fromEntries(participantTools.map(tool => [tool, sample(tool)]));
  for (const object of Object.values(originals)) await f.accepts(f.live.editor, creation(object));
  await f.hide(participantTools);
  const copy = (source, fields = {}, name = source.id) => creation({ ...source, id: randomUUID(), x: 700, ...fields }, copyOperationId(name, randomUUID()));
  for (const [tool, source] of Object.entries(originals)) await f.accepts(f.live.editor, copy(source), `copie : ${tool}`);
  await f.refuses(f.live.editor, copy(originals.sticky, {}, 'inconnu'), 'objet absent');
  await f.refuses(f.live.editor, creation({ ...originals.sticky, id: randomUUID() }), 'copie non déclarée');
  await f.refuses(f.live.editor, copy(originals.images, { url: otherPicture }), 'autre image');
  await f.refuses(f.live.editor, copy(originals.images, { url: icon }), 'icône tirée d’une image');
  await f.refuses(f.live.editor, copy(originals.shapes, { mindMapParentId: null }), 'nœud tiré d’une forme');
  await f.refuses(f.live.editor, copy(originals.sticky, { type: 'text' }), 'texte tiré d’un post-it');
  // Un objet d’un autre tableau ne sert pas de modèle.
  const { data } = await f.call(f.owner, '/duplicate', 'POST', {});
  const elsewhere = f.db.prepare('SELECT id FROM board_objects WHERE board_id = ?').all(data.board.id).find(({ id }) => !Object.values(originals).some(object => object.id === id));
  if (elsewhere) await f.refuses(f.live.editor, copy(originals.sticky, {}, elsewhere.id), 'objet d’un autre tableau');
});

test('putting back a deleted object never opens a hidden tool', async t => {
  const f = await limited(t);
  const note = sample('sticky');
  const image = sample('images');
  const drawing = sample('drawing');
  const removal = object => ({ id: randomUUID(), kind: 'delete', objectId: object.id });
  for (const object of [note, image, drawing]) await f.accepts(f.live.editor, creation(object));
  await f.hide(participantTools);
  for (const object of [note, image, drawing]) await f.accepts(f.live.editor, removal(object), 'supprimer reste permis');
  for (const forged of [{ ...image, id: note.id }, { ...drawing, id: note.id }, { ...boardObject('rect'), id: note.id }, { ...image, url: otherPicture }]) {
    await f.refuses(f.live.editor, creation(forged), `${forged.type} sous un identifiant supprimé`);
  }
  for (const object of [note, image, drawing]) await f.accepts(f.live.editor, creation(object), `remettre : ${object.type}`);

  // Journal des suppressions vidé : la création d’origine dit encore quel outil a servi.
  for (const object of [note, image]) await f.accepts(f.live.editor, removal(object));
  f.db.prepare('DELETE FROM board_object_preimages WHERE board_id = ?').run(f.boardId);
  await f.refuses(f.live.editor, creation({ ...image, id: note.id }));
  await f.refuses(f.live.editor, creation({ ...image, url: otherPicture }));
  for (const object of [note, image]) await f.accepts(f.live.editor, creation(object), `remettre plus tard : ${object.type}`);
});

test('two hundred copies stay cheap on a crowded board', async t => {
  const f = await limited(t);
  const insert = f.db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 0)');
  f.db.exec('BEGIN');
  for (let index = 0; index < 10_000; index += 1) {
    const object = { ...boardObject('sticky', { text: '' }), id: `n${index}` };
    insert.run(f.boardId, object.id, JSON.stringify(object));
  }
  f.db.exec('COMMIT');
  await f.hide(['sticky']);
  const copies = source => Array.from({ length: 200 }, () => creation(boardObject('sticky', { text: '' }), copyOperationId(source, randomUUID())));
  const started = performance.now();
  const reply = await f.batch(copies('n9999'));
  assert.equal(reply.type, 'op', reply.code);
  assert.ok(performance.now() - started < 2_500, 'une lecture par copie, pas un parcours du tableau');
});

test('older pages keep their three boxes without reopening a tool', async t => {
  const f = await limited(t);
  const change = (body, query = '') => f.call(f.owner, `/workshop/tools${query}`, 'PATCH', { expectedVersion: f.version(), draftScope: f.live.owner.scope, active: true, ...body });
  await f.hide(['sticky', 'icons']);
  const legacy = (await f.call(f.owner, '/workshop/tools?shapeTools=1')).data.workshopTools;
  assert.deepEqual(legacy, { version: 1, active: true, images: false, drawing: true, shapes: true }, 'une page ancienne masque tout le groupe');
  assert.equal((await change({ images: false, drawing: false, shapes: true }, '?shapeTools=1')).status, 200);
  const { hidden } = (await f.call(f.editor, '/workshop/tools?participantTools=1')).data.workshopTools;
  assert.deepEqual(hidden, ['sticky', 'icons', 'drawing'], 'elle ne change que la case qu’elle bouge');
  // Réglage écrit par une version précédente, sans la liste : les trois colonnes font foi.
  f.db.prepare('UPDATE board_workshop_tools SET version = version + 1, images = 0, drawing = 1, shapes = 1 WHERE board_id = ?').run(f.boardId);
  assert.deepEqual((await f.call(f.editor, '/workshop/tools?participantTools=1')).data.workshopTools.hidden, ['icons', 'images']);
  await f.accepts(f.live.editor, creation(sample('sticky')));
  await f.refuses(f.live.editor, creation(sample('icons')));
});

test('a setting names known tools only, once each', async t => {
  const f = await limited(t);
  for (const hidden of ['sticky', ['minuteur'], ['sticky', 'sticky'], null, [1]]) {
    const { status } = await f.call(f.owner, '/workshop/tools?participantTools=1', 'PATCH', { expectedVersion: 0, draftScope: f.live.owner.scope, active: true, hidden });
    assert.equal(status, 400, JSON.stringify(hidden));
  }
});

test('a linked copy follows the tool of its original', async t => {
  const f = await limited(t);
  const [note, shape] = [sample('sticky'), sample('shapes')];
  for (const object of [note, shape]) await f.accepts(f.live.editor, creation(object));
  const link = (actor, live, source) => f.call(actor, '/synced-copies', 'POST', {
    id: randomUUID(), sourceBoardId: f.boardId, sourceObjectId: source.id, draftScope: live.scope, x: 320, y: 240 });
  await f.hide(['shapes']);
  assert.equal((await link(f.editor, f.live.editor, note)).status, 201);
  assert.equal((await link(f.editor, f.live.editor, shape)).data.code, refusal);
  await f.hide(['sticky']);
  assert.equal((await link(f.editor, f.live.editor, note)).data.code, refusal);
  assert.equal((await link(f.editor, f.live.editor, shape)).status, 201);
  assert.equal((await link(f.facilitator, f.live.facilitator, note)).status, 201);
});

test('importing a file follows its own box', async t => {
  const f = await limited(t);
  const upload = async (actor, live) => {
    const response = await fetch(`${f.url}${f.path}/attachments/${randomUUID()}`, { method: 'PUT', body: Buffer.from('Consigne de recette'), headers: {
      Cookie: actor.cookie, 'X-MonApp-Account': actor.id, 'X-MonApp-Draft-Scope': live.scope, 'Content-Type': 'application/octet-stream', 'X-MonApp-File-Name': 'recette.txt' } });
    return { status: response.status, data: await response.json() };
  };
  await f.hide(participantTools.filter(tool => tool !== 'import'));
  assert.equal((await upload(f.editor, f.live.editor)).status, 201);
  await f.hide(['import']);
  assert.equal((await upload(f.editor, f.live.editor)).data.code, refusal);
  assert.equal((await upload(f.facilitator, f.live.facilitator)).status, 201);
});

test('a private round follows the sticky box without locking the notes already written', async t => {
  const f = await limited(t);
  const round = (person, body) => f.call(person, '/private-workshop', 'POST', body);
  const { data: { round: { id: roundId } } } = await round(f.owner, { action: 'start', anonymous: false, allowOthersToClose: false, allowSelfReveal: false });
  const save = (person, noteId, text) => round(person, { action: 'save-note', roundId, noteId, text, x: 40, y: 40 });
  const [kept, late] = [randomUUID(), randomUUID()];
  assert.equal((await save(f.editor, kept, 'Avant')).status, 200);
  await f.hide(['sticky']);
  assert.equal((await save(f.editor, late, 'Après')).data.code, refusal);
  assert.equal((await save(f.editor, kept, 'Avant, relu')).status, 200);
  assert.equal((await save(f.facilitator, randomUUID(), 'Consigne')).status, 200);
  assert.equal((await round(f.owner, { action: 'close', roundId })).status, 200);
  assert.deepEqual((await f.objects()).filter(({ type }) => type === 'sticky').map(({ text }) => text).sort(), ['Avant, relu', 'Consigne']);
});
