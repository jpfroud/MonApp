import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { blankBoardChart, encodeBoardChart } from '../../server/board-chart.mjs';
import { blankBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';
import { copyOperationId, copySourceId, creationTool, participantTools, repeatsObject } from '../../server/participant-tools.mjs';
import { isPictogram } from '../../server/pictogram-png.mjs';
import { boardObject, boardWithRoles, creation } from '../support/board-roles.mjs';
import { firstIcon, libraryIcon } from '../support/icons.mjs';
import { gridBoard, ids, place, sticky } from './grid-board-support.mjs';
import { request } from './support.mjs';

const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const otherPicture = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const icon = firstIcon('lightbulb', '#243e52');
const pen = { points: [{ x: 0, y: 0 }, { x: 200, y: 140 }], strokeWidth: 4 };
const samples = {
  sticky: [['sticky', { text: 'Idée' }]],
  text: [['text', { text: 'Titre' }]],
  shapes: [['rect'], ['ellipse'], ['line'], ['arrow'], ['connector']],
  icons: [['image', { url: icon }], ['image', { url: libraryIcon('rocket', '#243e52') }]],
  images: [['image', { url: picture }]],
  mindMaps: [['rect', { text: 'Idée centrale', mindMapParentId: null }]],
  tables: [['frame', { text: 'Zone' }], ['table', { text: 'A\tB\n1\t2' }]],
  drawing: [['pen', pen]],
  content: [['card', { text: 'Tâche' }], ['document', { text: encodeBoardDocument(blankBoardDocument()) }], ['code', { text: 'let a = 1' }],
    ['chart', { text: encodeBoardChart({ ...blankBoardChart(), kind: 'bar', title: 'Avis', rows: [{ label: 'Oui', value: 2 }] }) }]],
  // La bibliothèque pose des objets d’autres outils : son essai est plus bas.
  library: [],
  import: [['video', { text: 'Extrait', attachmentId: null }]],
};
const creators = participantTools.filter(tool => samples[tool].length);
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
  /** Change le type d’un objet simple comme la page le fait ; `previousId` désigne la conversion à annuler. */
  const convert = async (person, object, target, previousId) => {
    const { data: { revision, objects } } = await f.call(f.owner);
    const requestId = randomUUID();
    const { status, data } = await f.call(person, `/object-conversion/${object.id}`, 'POST', { requestId, draftScope: f.scopeOf(person), observedRevision: revision,
      currentObject: objects.find(({ id }) => id === object.id), currentFormat: null, target, ...(previousId && { previousId }) });
    return { requestId, answer: status === 201 ? target : data.code };
  };
  return Object.assign(f, { batch, convert, live: { owner, editor, facilitator }, hide, accepts, refuses, version: () => version });
}

test('every object of the bar belongs to one tool', () => {
  assert.deepEqual(Object.keys(samples), [...participantTools]);
  for (const [tool, objects] of Object.entries(samples)) {
    for (const [type, fields] of objects) {
      assert.equal(creationTool(boardObject(type, fields), isPictogram), tool, type);
      assert.equal(creationTool(boardObject(type, fields)), tool, `${type}, sans relire le dessin`);
    }
  }
  // L’en-tête d’une icône ne suffit pas au serveur.
  const forged = boardObject('image', { url: `${icon.slice(0, 120)}${'A'.repeat(200)}` });
  assert.deepEqual([creationTool(forged), creationTool(forged, isPictogram)], ['icons', 'images']);
  const id = randomUUID();
  assert.equal(copySourceId(copyOperationId('note-1', id)), 'note-1');
  assert.equal(copySourceId(id), undefined);
  assert.equal(copyOperationId('n'.repeat(128), id), id, 'un nom trop long redevient une création ordinaire');
  assert.equal(repeatsObject({ type: 'image', url: picture }, { type: 'image', url: otherPicture }), false);
  assert.equal(repeatsObject({ type: 'rect', mindMapParentId: null }, { type: 'rect' }), false);
});

test('each hidden tool is refused by the server, one by one', async t => {
  const f = await limited(t);
  for (const tool of creators) {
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
  for (const tool of creators) await f.refuses(f.live.editor, creation(sample(tool)), tool);
  await f.hide(participantTools, false);
  for (const tool of creators) await f.accepts(f.live.editor, creation(sample(tool)), `${tool}, limites arrêtées`);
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

const update = (object, patch) => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch });

test('converting an object asks for the tool of its new type, and undoing it asks for nothing', async t => {
  const f = await limited(t);
  const [note, paragraph, converted, framed] = [boardObject('sticky', { text: 'Idée' }), ...['Titre', 'Rappel', 'Étape'].map(text => boardObject('text', { text }))];
  for (const object of [note, paragraph, converted, framed]) await f.accepts(f.live.editor, creation(object));
  const [toNote, toShape] = [await f.convert(f.editor, converted, 'sticky'), await f.convert(f.editor, framed, 'rect')];
  assert.deepEqual([toNote.answer, toShape.answer], ['sticky', 'rect']);

  for (const [hidden, object, target] of [['text', note, 'text'], ['sticky', paragraph, 'sticky'], ['shapes', paragraph, 'rect'], ['shapes', paragraph, 'ellipse']]) {
    await f.hide([hidden]);
    assert.equal((await f.convert(f.editor, object, target)).answer, refusal, `${object.type} vers ${target}`);
  }
  // Annuler une conversion remet l’objet d’avant, même si son outil vient d’être retiré ; une preuve inventée ne passe pas.
  await f.hide(['shapes', 'text']);
  assert.equal((await f.convert(f.editor, converted, 'text', randomUUID())).answer, 'object_conversion_changed');
  assert.equal((await f.convert(f.editor, converted, 'text', toShape.requestId)).answer, 'object_conversion_changed');
  assert.equal((await f.convert(f.editor, converted, 'text', toNote.requestId)).answer, 'text');
  assert.equal((await f.convert(f.editor, framed, 'text', toShape.requestId)).answer, 'text');
  assert.equal((await f.convert(f.facilitator, note, 'rect')).answer, 'rect', 'la personne qui anime garde tout');
});

test('a copied stroke keeps its line, and nobody redraws it without the drawing tool', async t => {
  const f = await limited(t);
  const stroke = sample('drawing');
  await f.accepts(f.live.editor, creation(stroke));
  await f.hide(['drawing']);
  const points = [{ x: 0, y: 140 }, { x: 90, y: 10 }, { x: 200, y: 140 }];
  const copyOf = object => creation({ ...object, id: randomUUID() }, copyOperationId(stroke.id, randomUUID()));
  await f.refuses(f.live.editor, copyOf({ ...stroke, points }), 'autre tracé sous le nom du premier');
  await f.refuses(f.live.editor, update(stroke, { points }), 'tracé refait');
  await f.accepts(f.live.editor, copyOf({ ...stroke, x: 640, color: '#b42318' }), 'doubler le trait');
  await f.accepts(f.live.editor, update(stroke, { x: 12, w: 320, color: '#1f6f54' }), 'déplacer, agrandir et colorer le trait');
  await f.accepts(f.live.facilitator, update(stroke, { points }), 'la personne qui anime');
});

test('a sketch needs the drawing tool, and a mind map node keeps its own shape', async t => {
  const f = await limited(t);
  const [first, second] = [[[[10, 10], [400, 600]]], [[[20, 20], [500, 100]]]];
  const [plain, drawn] = [sample('sticky'), { ...sample('sticky'), stickySketch: first }];
  for (const object of [plain, drawn]) await f.accepts(f.live.editor, creation(object));
  const sketch = async (object, strokes, expected) => ({ ...update(object, { stickySketch: strokes }), expectedFrameLayout: { x: object.x, y: object.y, parentId: null,
    stickySketch: { observedRevision: (await f.call(f.owner)).data.revision, strokes: expected } } });
  await f.hide(['drawing', 'shapes']);
  await f.refuses(f.live.editor, creation({ ...drawn, id: randomUUID() }), 'post-it créé avec son croquis');
  await f.refuses(f.live.editor, await sketch(plain, second, null), 'croquis ajouté');
  await f.refuses(f.live.editor, await sketch(drawn, second, first), 'croquis refait');
  await f.refuses(f.live.editor, creation({ ...drawn, id: randomUUID() }, copyOperationId(plain.id, randomUUID())), 'croquis tiré d’un post-it qui n’en a pas');
  await f.refuses(f.live.editor, creation({ ...drawn, id: randomUUID(), stickySketch: second }, copyOperationId(drawn.id, randomUUID())), 'autre croquis sous le nom du premier');
  await f.accepts(f.live.editor, creation({ ...drawn, id: randomUUID() }, copyOperationId(drawn.id, randomUUID())), 'doubler le post-it et son croquis');
  await f.accepts(f.live.editor, await sketch(drawn, null, first), 'retirer un croquis');
  await f.accepts(f.live.facilitator, await sketch(plain, second, null), 'la personne qui anime');

  const [node] = samples.mindMaps[0].slice(1);
  await f.accepts(f.live.editor, creation(boardObject('rect', { ...node, shape: 'rounded-rectangle' })), 'nœud');
  await f.refuses(f.live.editor, creation(boardObject('rect', { ...node, shape: 'diamond' })), 'losange présenté comme un nœud');
});

test('changing the file of an image follows the same limits', async t => {
  const f = await limited(t);
  const [note, image] = [boardObject('sticky', { text: 'Idée' }), boardObject('image', { url: picture })];
  for (const object of [note, image]) await f.accepts(f.live.editor, creation(object));
  await f.hide(['images']);
  await f.refuses(f.live.editor, update(image, { url: otherPicture }), 'autre image');
  for (const patch of [{ text: 'Idée relue' }, { x: 300, y: 40 }]) await f.accepts(f.live.editor, update(note, patch), 'un objet présent reste modifiable');
  await f.accepts(f.live.editor, update(image, { x: 12 }));

  // Le dessin compte, pas l’en-tête : une image qui imite une icône suit la case « Images ».
  const real = libraryIcon('rocket', '#243e52');
  const disguised = () => boardObject('image', { url: `${real.slice(0, -60)}${real.at(-60) === 'A' ? 'B' : 'A'}${real.slice(-59)}` });
  await f.refuses(f.live.editor, creation(disguised()), 'image à l’en-tête d’une icône');
  await f.accepts(f.live.editor, creation(boardObject('image', { url: real })), 'vraie icône');
  await f.hide(['icons']);
  await f.accepts(f.live.editor, creation(disguised()), 'la même image, quand les images sont proposées');
  await f.refuses(f.live.editor, creation(boardObject('image', { url: real })), 'vraie icône, outil retiré');
});

test('a refused batch writes nothing', async t => {
  const f = await limited(t);
  await f.hide(['images']);
  assert.equal((await f.batch([creation(sample('sticky')), creation(sample('images')), creation(sample('text'))])).code, refusal);
  assert.deepEqual(await f.objects(), []);
  assert.equal((await f.batch([creation(sample('sticky')), creation(sample('text'))])).type, 'op');
});

test('a grid is duplicated without its tool, alone or with others', async t => {
  const f = await limited(t);
  const grids = [sample('tables'), sample('tables')].map((_, index) => boardObject('table', { text: `Ville\tAvis\nLyon\t${index}`, x: 500 * index }));
  for (const grid of grids) await f.accepts(f.live.editor, creation(grid));
  const live = await f.open(f.editor, ['richText', 'richTextCells', 'richTextCellLists', 'richTextCellLinks', 'tableIndependentCopies', 'tableIndependentCopyBatches']);
  assert.equal(live.snapshot.tableIndependentCopyBatches, true);
  await f.hide(['tables']);
  const generation = ({ id }) => f.db.prepare('SELECT created_revision AS revision FROM board_objects WHERE board_id = ? AND id = ?').get(f.boardId, id).revision;
  const source = grid => ({ sourceId: grid.id, sourceGeneration: generation(grid), objectId: randomUUID() });
  const ask = async (type, command) => {
    const id = randomUUID();
    live.send({ type, command: { id, draftScope: live.scope, ...command } });
    return live.next(frame => frame.receipt?.id === id || frame.opId === id || frame.id === id && frame.type === 'batch-error');
  };
  const observed = async () => (await f.call(f.owner)).data.revision;
  const alone = await ask('table-independent-copy', { action: 'copy', observedRevision: await observed(), ...source(grids[0]) });
  assert.equal(alone.type, 'table-independent-copy-ack', alone.code);
  const together = await ask('table-independent-copy-group', { action: 'copy', observedRevision: await observed(), items: grids.map(source) });
  assert.equal(together.type, 'table-independent-copy-group-ack', together.code);
  assert.equal((await f.objects()).length, 5);
  await f.refuses(f.live.editor, creation(sample('tables')), 'une nouvelle grille reste refusée');
});

test('a note taken out of a grid finds its place again without the sticky tool', async t => {
  const board = await gridBoard(t, ids(3).map(id => sticky(id)));
  const { draftScope } = await board.read(board.owner);
  const limits = await board.call(board.owner, `${board.path}/workshop/tools?participantTools=1`, 'PATCH',
    { expectedVersion: 0, draftScope, active: true, hidden: ['sticky'] });
  assert.equal(limits.status, 200, limits.data?.code);
  const editor = await board.open(board.editor);
  const before = await board.read();
  assert.equal((await editor.operate({ kind: 'delete', objectId: 'n2' })).code, undefined);
  await board.expectOrder(['n1', 'n3']);
  const back = { kind: 'create', object: before.byId.get('n2'), gridPlace: place('n1', 1) };
  assert.equal((await editor.operate({ ...back, object: { ...back.object, id: randomUUID() } })).code, refusal, 'une note neuve reste refusée');
  await board.expectOrder(['n1', 'n3']);
  assert.equal((await editor.operate(back)).code, undefined);
  await board.expectOrder(['n1', 'n2', 'n3']);
});

test('duplicating an object needs no tool, and gives no other one', async t => {
  const f = await limited(t);
  const originals = Object.fromEntries(creators.map(tool => [tool, sample(tool)]));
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
  const elsewhere = sample('sticky');
  const { status } = await request(f.url, '/api/boards/import', { cookie: f.editor.cookie, method: 'POST', body: { name: 'Autre tableau', objects: [elsewhere] } });
  assert.equal(status, 201);
  await f.refuses(f.live.editor, copy(elsewhere), 'objet d’un autre tableau');
});

test('changing the form of a paste asks for the tool of the new form, and going back asks for nothing', async t => {
  const { live, call, owner, hide, accepts } = await limited(t);
  const swap = async (person, removed, objects) => {
    const { data } = await call(owner);
    const operations = [...removed.map(({ id }) => ({ id: randomUUID(), kind: 'delete', objectId: id })), ...objects.map(object => creation(object))];
    const id = randomUUID();
    person.send({ type: 'op-batch-paste-change', id, draftScope: person.scope, observedRevision: data.revision, operations });
    const reply = await person.next(frame => frame.op?.id === operations.at(-1).id || (frame.id === id && frame.type === 'batch-error'), 5000);
    return reply.code ?? reply.type;
  };
  const shown = async () => (await call(owner)).data.objects.map(({ id }) => id).sort();
  const notes = ['Un', 'Deux'].map(text => boardObject('sticky', { text }));
  const lines = ['Un', 'Deux'].map(text => boardObject('text', { text }));
  const grid = boardObject('table', { text: 'Un\nDeux' });
  const pasted = notes.map(({ id }) => id).sort();
  for (const object of notes) await accepts(live.editor, creation(object));

  await hide(['text']);
  assert.equal(await swap(live.editor, notes, lines), refusal);
  assert.deepEqual(await shown(), pasted, 'un refus ne retire rien');
  assert.equal(await swap(live.editor, notes, [grid]), 'op');
  await hide(['sticky', 'text', 'tables']);
  assert.equal(await swap(live.editor, [grid], [boardObject('sticky', { text: 'Un' })]), refusal);
  assert.equal(await swap(live.editor, [grid], notes), 'op', 'annuler remet les post-it déjà posés');
  assert.deepEqual(await shown(), pasted);
  assert.equal(await swap(live.facilitator, notes, lines), 'op', 'une personne qui anime garde toutes les formes');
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
  // Un objet supprimé depuis longtemps se remet, mais ne se double plus.
  const copyOf = source => creation({ ...source, id: randomUUID() }, copyOperationId(source.id, randomUUID()));
  for (const object of [note, image]) await f.refuses(f.live.editor, copyOf(object), `doubler plus tard : ${object.type}`);
  for (const object of [note, image]) await f.accepts(f.live.editor, creation(object), `remettre plus tard : ${object.type}`);
  await f.accepts(f.live.editor, removal(note));
  await f.accepts(f.live.editor, copyOf(note), 'doubler un objet coupé à l’instant');
  f.db.prepare('UPDATE board_object_preimages SET expires_at = 1 WHERE board_id = ?').run(f.boardId);
  await f.refuses(f.live.editor, copyOf(note), 'délai écoulé, journal pas encore vidé');
});

test('copying stays cheap on a crowded board', async t => {
  const f = await limited(t);
  const insert = f.db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 0)');
  f.db.exec('BEGIN');
  for (let index = 0; index < 10_000; index += 1) {
    const object = { ...boardObject('sticky', { text: '' }), id: `n${index}` };
    insert.run(f.boardId, object.id, JSON.stringify(object));
  }
  f.db.exec('COMMIT');
  await f.hide(['sticky']);
  // Le plus rapide de trois lots, face à des créations ordinaires de la même personne : la mesure ne dépend pas de la machine.
  const fastest = async next => {
    const durations = [];
    for (let round = 0; round < 3; round += 1) {
      const operations = Array.from({ length: 50 }, next);
      const started = performance.now();
      const reply = await f.batch(operations);
      durations.push(performance.now() - started);
      assert.equal(reply.type, 'op', reply.code);
    }
    return Math.min(...durations);
  };
  const ordinary = await fastest(() => creation(boardObject('text', { text: 'Titre' })));
  const copies = await fastest(() => creation(boardObject('sticky', { text: '' }), copyOperationId('n9999', randomUUID())));
  assert.ok(copies < 6 * ordinary, `une lecture par copie, pas un parcours du tableau : ${copies.toFixed(0)} ms contre ${ordinary.toFixed(0)} ms`);
  t.diagnostic(`copies ${copies.toFixed(0)} ms, créations ordinaires ${ordinary.toFixed(0)} ms`);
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
  const sketched = { ...sample('sticky'), stickySketch: [[[10, 10], [400, 600]]] };
  for (const object of [note, shape, sketched]) await f.accepts(f.live.editor, creation(object));
  const link = (actor, live, source) => f.call(actor, '/synced-copies', 'POST', {
    id: randomUUID(), sourceBoardId: f.boardId, sourceObjectId: source.id, draftScope: live.scope, x: 320, y: 240 });
  await f.hide(['shapes']);
  assert.equal((await link(f.editor, f.live.editor, note)).status, 201);
  assert.equal((await link(f.editor, f.live.editor, shape)).data.code, refusal);
  await f.hide(['sticky']);
  assert.equal((await link(f.editor, f.live.editor, note)).data.code, refusal);
  assert.equal((await link(f.editor, f.live.editor, shape)).status, 201);
  assert.equal((await link(f.facilitator, f.live.facilitator, note)).status, 201);
  await f.hide(['drawing']);
  assert.equal((await link(f.editor, f.live.editor, note)).status, 201);
  assert.equal((await link(f.editor, f.live.editor, sketched)).data.code, refusal, 'le croquis d’un post-it demande aussi « Dessiner »');
});

test('placing a saved content follows the library box and the tool of each object', async t => {
  const f = await limited(t);
  const change = (person, body) => f.call(f[person], '/scene-placements', 'POST', { id: randomUUID(), draftScope: f.live[person].scope, ...body });
  const place = (person, objects, more) => change(person, { action: 'place', scene: { objects }, ...more });
  const undo = (person, previousId) => change(person, { action: 'undo', previousId, restored: [] });
  const shown = async () => (await f.objects()).map(({ text }) => text).sort();
  const refused = async (answer, message) => {
    const { status, data } = await answer;
    assert.deepEqual([status, data.code], [403, refusal], message);
  };
  const [note, title, outline] = [boardObject('sticky', { text: 'Rituel' }), boardObject('text', { text: 'Titre' }), boardObject('rect', { text: 'Cadre' })];
  const freed = [];
  for (const person of ['editor', 'owner']) {
    const object = boardObject('sticky', { text: person });
    await f.accepts(f.live[person], creation(object));
    await f.accepts(f.live[person], { id: randomUUID(), kind: 'delete', objectId: object.id });
    freed.push(object);
  }
  const id = randomUUID();
  const first = await place('editor', [note, title], { id });
  assert.equal(first.status, 201, first.data.code);

  await f.hide(['library']);
  await refused(place('editor', [boardObject('text', { text: 'Refusé' })]), 'outil retiré');
  // Un identifiant libéré par une suppression ne dispense pas de l’outil : seul le retour du même contenu le fait.
  for (const object of freed) await refused(place('editor', [object]), `identifiant libéré par ${object.text}`);
  assert.deepEqual((await place('editor', [note, title], { id })).data, first.data, 'une demande déjà faite garde sa réponse');
  for (const person of ['facilitator', 'owner']) assert.equal((await place(person, [boardObject('text', { text: person })])).status, 201, person);
  assert.equal((await undo('editor', id)).status, 201, 'retirer ne demande aucun outil');
  assert.deepEqual(await shown(), ['facilitator', 'owner']);
  await f.hide(['library', 'sticky', 'text']);
  await refused(place('editor', [note, title, outline]), 'un objet nouveau parmi ceux que l’on remet');
  await refused(place('editor', [{ ...note, text: 'Autre texte' }, title]), 'un contenu nouveau sous les mêmes identifiants');
  await refused(place('editor', [note, { ...title, type: 'sticky' }]), 'post-it sous l’identifiant d’un texte supprimé');
  assert.equal((await place('editor', [note, title])).status, 201, 'rétablir remet les mêmes objets');
  assert.deepEqual(await shown(), ['Rituel', 'Titre', 'facilitator', 'owner']);

  await f.hide(['sticky']);
  const objects = [outline, boardObject('sticky', { text: 'Refusé', tags: ['Terrain'] })];
  await refused(place('editor', objects, { scene: { objects, stickyTags: [{ label: 'Terrain', color: '#2266cc' }] } }), 'l’outil d’un seul objet suffit');
  assert.equal((await shown()).length, 4, 'un refus ne pose rien');
  assert.deepEqual((await f.call(f.owner)).data.boardTags?.tags ?? [], [], 'ni la couleur de ses étiquettes');
  assert.equal((await place('editor', [outline])).status, 201);
  await f.hide(['library', 'sticky'], false);
  assert.equal((await place('editor', [boardObject('sticky', { text: 'Limites arrêtées' })])).status, 201);
});

test('importing a file follows its own box', async t => {
  const f = await limited(t);
  const upload = async (actor, live) => {
    const response = await fetch(`${f.url}${f.path}/attachments/${randomUUID()}`, { method: 'PUT', body: Buffer.from('Consigne de recette'), headers: {
      Cookie: actor.cookie, 'X-Canevif-Account': actor.id, 'X-Canevif-Draft-Scope': live.scope, 'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': 'recette.txt' } });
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
