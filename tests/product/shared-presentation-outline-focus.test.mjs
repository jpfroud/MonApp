import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function response(promise, expected = 200) {
  const { status, data } = await promise;
  assert.equal(status, expected, data?.code);
  return data;
}

function presentation(client, step) {
  return client.next(message => message.type === 'shared-presentation' && message.presentation?.step === step)
    .then(message => message.presentation);
}

function expectRejection(client, type, fields, code) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.socket.off('message', receive);
      reject(new Error(`WebSocket error timed out: ${code}`));
    }, 3_000);
    function receive(raw) {
      const message = JSON.parse(String(raw));
      if (message.type !== 'error') return;
      clearTimeout(timer);
      client.socket.off('message', receive);
      try { assert.equal(message.code, code); resolve(); } catch (error) { reject(error); }
    }
    client.socket.on('message', receive);
    send(client, type, fields);
  });
}

function send(client, action, fields = {}) {
  client.send({ type: `shared-presentation-${action}`, draftScope: client.snapshot.draftScope, ...fields });
}

test('shared outline focus attests one native note without widening legacy state or writing the board', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const connections = [];
  t.after(async () => {
    try { await Promise.all(connections.map(connection => connection.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, reader] = await Promise.all(['Lou Origine', 'Jo Édition', 'Ari Lecture'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path,
    { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
  const frame = { id: randomUUID(), type: 'frame', text: 'Zone de référence', x: -610, y: 120, w: 440, h: 270 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Cap indigo', x: 120, y: 60, w: 162, h: 110,
    stickySketch: [[[180, 680], [810, 410]]], linkUrl: 'https://example.test/plan-prive' };
  const unpinned = { ...note, id: randomUUID(), text: 'Sans repère', x: 360 };
  const { board } = await response(call(owner, '/api/boards/import', 'POST',
    { name: 'Cadrage partagé du plan', objects: [frame, note, unpinned] }), 201);
  const path = `/api/boards/${board.id}`;
  const outlinePath = path + '/presentation-outline';
  await Promise.all([[editor, 'editor'], [reader, 'viewer']].map(([actor, role]) =>
    response(call(owner, path + '/share', 'POST', { email: actor.email, role }))));

  async function connect(actor, compatible = true) {
    const flags = compatible ? [['presentationOutline', '1'], ['presentationOutlineFocus', '1']] : [];
    const client = connectBoard(app.url, board.id, actor.cookie, [['account', actor.id], ...flags]);
    connections.push(client);
    await client.open;
    const snapshot = await client.next(message => message.type === 'snapshot');
    assert.equal(snapshot.presentationOutlineFocus, compatible ? true : undefined);
    return { ...client, snapshot };
  }
  async function write(client, kind, fields) {
    const op = { id: randomUUID(), kind, ...fields };
    client.send({ type: 'op', draftScope: client.snapshot.draftScope, op });
    const commit = await client.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(commit.type, 'op', commit.code);
    return commit.revision;
  }
  async function scene() {
    const { revision, objects } = await response(call(owner, path));
    return { revision, objects };
  }

  const [host, member, viewer, legacy] = await Promise.all([connect(owner), connect(editor), connect(reader), connect(reader, false)]);
  const initialScene = await scene();
  const { outline: empty } = await response(call(owner, outlinePath));
  const outlineMutation = (action, expectedVersion, observedRevision) => call(owner, outlinePath, 'PATCH', {
    action, expectedVersion, observedRevision, objectId: note.id, draftScope: host.snapshot.draftScope,
  });
  const { outline: pinned } = await response(outlineMutation('add', empty.version, initialScene.revision));
  const [{ generation }] = pinned.steps;
  assert.ok(Number.isSafeInteger(generation));

  send(host, 'start');
  const opened = await presentation(host, 0);
  const fields = { id: opened.id, step: 0, objectId: note.id, generation };
  await expectRejection(host, 'outline-focus', fields, 'shared_presentation_outline_unavailable');
  send(host, 'mode', { id: opened.id, step: 0, mode: 'canvas' });
  const active = { ...fields, step: 1 };
  await presentation(host, active.step);
  await expectRejection(member, 'outline-focus', active, 'shared_presentation_host_required');
  await expectRejection(host, 'outline-focus', { ...active, text: note.text }, 'invalid_request');
  await expectRejection(host, 'outline-focus', { ...active, generation: 1.5 }, 'invalid_request');
  await expectRejection(host, 'outline-focus', { ...active, generation: generation + 10 }, 'shared_presentation_outline_unavailable');
  await expectRejection(host, 'outline-focus', { ...active, objectId: unpinned.id }, 'shared_presentation_outline_unavailable');
  await expectRejection(host, 'outline-focus', fields, 'shared_presentation_changed');
  assert.deepEqual(await scene(), initialScene);

  send(host, 'outline-focus', active);
  const focused = await presentation(viewer, 2);
  const publicCanvas = { id: opened.id, step: 2, frameId: frame.id, index: 0, count: 1, canvas: true, host: opened.host };
  assert.deepEqual(focused, {
    ...publicCanvas, outlineTarget: { id: note.id, generation, sourceRevision: initialScene.revision },
  });
  assert.deepEqual(await presentation(legacy, 2), publicCanvas);
  assert.deepEqual(await scene(), initialScene);

  const styledRevision = await write(member, 'update', { objectId: note.id, patch: { fill: '#f1daa2' } });
  const late = await connect(reader);
  assert.equal(late.snapshot.revision, styledRevision);
  assert.deepEqual(await presentation(late, 2), {
    ...publicCanvas, outlineTarget: { id: note.id, generation, sourceRevision: styledRevision },
  });

  const hiddenRevision = await write(member, 'update', { objectId: note.id, patch: { opacity: 0 } });
  assert.deepEqual(await presentation(viewer, 3), { ...publicCanvas, step: 3 });
  assert.equal((await scene()).revision, hiddenRevision);
  const visibleRevision = await write(member, 'update', { objectId: note.id, patch: { opacity: 1 } });
  const visibleAgain = await connect(reader);
  assert.deepEqual(await presentation(visibleAgain, 3), { ...publicCanvas, step: 3 });
  send(host, 'outline-focus', { ...active, step: 3 });
  const expectedTarget = { id: note.id, generation, sourceRevision: visibleRevision };
  assert.deepEqual((await presentation(viewer, 4)).outlineTarget, expectedTarget);
  const boundsPath = path + '/appearance/canvas-bounds';
  const setBounds = (expectedVersion, bounds) => response(call(owner, boundsPath, 'PATCH', {
    expectedVersion, bounds, draftScope: host.snapshot.draftScope,
  }));
  await setBounds(0, { width: 560, height: 900 });
  assert.deepEqual(await presentation(viewer, 5), { ...publicCanvas, step: 5 });
  await expectRejection(host, 'outline-focus', { ...active, step: 5 }, 'shared_presentation_outline_unavailable');
  await setBounds(1, null);
  send(host, 'outline-focus', { ...active, step: 5 });
  assert.deepEqual((await presentation(viewer, 6)).outlineTarget, expectedTarget);

  send(host, 'handoff', { id: opened.id, step: 6, targetUserId: editor.id });
  const { offer } = await member.next(message => message.type === 'shared-presentation-offer' && message.offer?.sessionId === opened.id);
  send(member, 'accept', { id: opened.id, offerId: offer.id });
  const handedOff = await presentation(viewer, 7);
  assert.equal(handedOff.host.id, editor.id);
  assert.equal(handedOff.canvas, true);
  assert.equal(Object.hasOwn(handedOff, 'outlineTarget'), false);
  await expectRejection(host, 'outline-focus', { ...active, step: 7 }, 'shared_presentation_host_required');
  send(member, 'outline-focus', { ...active, step: 7 });
  assert.deepEqual((await presentation(viewer, 8)).outlineTarget, expectedTarget);

  const beforeRemove = await scene();
  assert.deepEqual((await response(outlineMutation('remove', pinned.version, visibleRevision))).outline.steps, []);
  assert.deepEqual(await presentation(viewer, 9), { ...handedOff, step: 9 });
  await expectRejection(member, 'outline-focus', { ...active, step: 9 }, 'shared_presentation_outline_unavailable');
  assert.deepEqual(await scene(), beforeRemove);
});

test('shared paragraph focus is negotiated independently and clears when the pinned target stops being visible', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const connections = [];
  t.after(async () => {
    try { await Promise.all(connections.map(connection => connection.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, reader] = await Promise.all(['Lou Origine', 'Jo Édition', 'Ari Lecture'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path,
    { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id, ...headers } });
  const frame = { id: randomUUID(), type: 'frame', text: 'Étape de départ', x: -610, y: 120, w: 440, h: 270 };
  const paragraph = { id: randomUUID(), type: 'text', text: 'Décider de la priorité', x: 120, y: 60, w: 260, h: 90 };
  const unpinned = { ...paragraph, id: randomUUID(), text: 'Paragraphe sans repère', x: 420 };
  const { board } = await response(call(owner, '/api/boards/import', 'POST',
    { name: 'Paragraphe en présentation', objects: [frame, paragraph, unpinned] }), 201);
  const path = '/api/boards/' + board.id;
  const outlinePath = path + '/presentation-outline';
  const paragraphsHeader = { 'X-Canevif-Outline-Paragraphs': '1' };
  await Promise.all([[editor, 'editor'], [reader, 'viewer']].map(([actor, role]) =>
    response(call(owner, path + '/share', 'POST', { email: actor.email, role }))));

  async function connect(actor, kind = 'modern') {
    const features = [['account', actor.id], ['presentationOutline', '1'], ['presentationOutlineFocus', '1']];
    if (kind === 'modern') features.push(['presentationOutlineParagraphs', '1']);
    if (kind !== 'legacy') features.push(['presentationOutlineParagraphFocus', '1']);
    const client = connectBoard(app.url, board.id, actor.cookie, features);
    connections.push(client);
    await client.open;
    const snapshot = await client.next(message => message.type === 'snapshot');
    assert.equal(snapshot.presentationOutlineFocus, true);
    assert.equal(snapshot.presentationOutlineParagraphFocus, kind === 'modern' ? true : undefined);
    return { ...client, snapshot };
  }
  async function changeOpacity(client, opacity) {
    const op = { id: randomUUID(), kind: 'update', objectId: paragraph.id, patch: { opacity } };
    client.send({ type: 'op', draftScope: client.snapshot.draftScope, op });
    const commit = await client.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(commit.type, 'op', commit.code);
    return commit.revision;
  }
  async function scene() {
    const { revision, objects } = await response(call(owner, path));
    return { revision, objects };
  }

  const [host, member, viewer, legacy, incompletelyNegotiated] = await Promise.all([
    connect(owner), connect(editor), connect(reader), connect(reader, 'legacy'), connect(reader, 'partial'),
  ]);
  const initialScene = await scene();
  const { outline: empty } = await response(call(owner, outlinePath, 'GET', undefined, paragraphsHeader));
  const outlineMutation = (action, expectedVersion, observedRevision) => call(owner, outlinePath, 'PATCH', {
    action, expectedVersion, observedRevision, objectId: paragraph.id, draftScope: host.snapshot.draftScope,
    ...(action === 'add' && { kind: 'text' }),
  }, paragraphsHeader);
  const { outline: pinned } = await response(outlineMutation('add', empty.version, initialScene.revision));
  const [step] = pinned.steps;
  const { generation } = step;
  assert.ok(Number.isSafeInteger(generation));
  assert.deepEqual(step, { id: paragraph.id, generation, kind: 'text' });

  send(host, 'start');
  const opened = await presentation(host, 0);
  const base = { id: opened.id, objectId: paragraph.id, generation };
  const focus = (stepNumber, more = {}) => ({ ...base, step: stepNumber, ...more });
  await expectRejection(host, 'outline-paragraph-focus', focus(0), 'shared_presentation_outline_unavailable');
  send(host, 'mode', { id: opened.id, step: 0, mode: 'canvas' });
  await presentation(host, 1);
  await expectRejection(member, 'outline-paragraph-focus', focus(1), 'shared_presentation_host_required');
  await expectRejection(host, 'outline-focus', focus(1), 'shared_presentation_outline_unavailable');
  await expectRejection(host, 'outline-paragraph-focus', focus(1, { objectId: unpinned.id }), 'shared_presentation_outline_unavailable');
  await expectRejection(host, 'outline-paragraph-focus', focus(1, { generation: generation + 10 }), 'shared_presentation_outline_unavailable');

  const frames = { ...paragraphsHeader, 'X-Canevif-Outline-Frames': '1' };
  const pin = (action, expectedVersion) => response(call(owner, outlinePath, 'PATCH', {
    action, expectedVersion, observedRevision: initialScene.revision,
    objectId: frame.id, draftScope: host.snapshot.draftScope, ...(action === 'add' && { kind: 'frame' }),
  }, frames));
  const { outline: withFrame } = await pin('add', pinned.version);
  const areaTarget = focus(1, { objectId: frame.id, generation: withFrame.steps.at(-1).generation });
  await expectRejection(host, 'outline-focus', areaTarget, 'shared_presentation_outline_unavailable');
  await expectRejection(host, 'outline-paragraph-focus', areaTarget, 'shared_presentation_outline_unavailable');
  await expectRejection(host, 'outline-frame-focus', areaTarget, 'shared_presentation_outline_unavailable');
  await pin('remove', withFrame.version);

  send(host, 'outline-paragraph-focus', focus(1));
  const blank = { id: opened.id, step: 2, frameId: frame.id, index: 0, count: 1, canvas: true, host: opened.host };
  const target = { id: paragraph.id, generation, sourceRevision: initialScene.revision, kind: 'text' };
  assert.deepEqual(await presentation(viewer, 2), { ...blank, outlineTarget: target });
  assert.deepEqual(await presentation(legacy, 2), blank);
  assert.deepEqual(await presentation(incompletelyNegotiated, 2), blank);
  assert.deepEqual(await scene(), initialScene);

  send(host, 'mode', { id: opened.id, step: 2, mode: 'frames' });
  const { canvas, ...frameState } = blank;
  assert.deepEqual(await presentation(viewer, 3), { ...frameState, step: 3 });
  send(host, 'mode', { id: opened.id, step: 3, mode: 'canvas' });
  assert.deepEqual(await presentation(viewer, 4), { ...blank, step: 4 });
  send(host, 'outline-paragraph-focus', focus(4));
  assert.deepEqual((await presentation(viewer, 5)).outlineTarget, target);

  await changeOpacity(member, 0);
  assert.deepEqual(await presentation(viewer, 6), { ...blank, step: 6 });
  await expectRejection(host, 'outline-paragraph-focus', focus(6), 'shared_presentation_outline_unavailable');
  const restored = await changeOpacity(member, 1);
  const late = await connect(reader);
  assert.deepEqual(await presentation(late, 6), { ...blank, step: 6 });
  send(host, 'outline-paragraph-focus', focus(6));
  const currentTarget = { ...target, sourceRevision: restored };
  assert.deepEqual((await presentation(viewer, 7)).outlineTarget, currentTarget);

  const beforeRemove = await scene();
  const { outline: removed } = await response(outlineMutation('remove', pinned.version, restored));
  assert.deepEqual(removed.steps, []);
  assert.deepEqual(await presentation(viewer, 8), { ...blank, step: 8 });
  await expectRejection(host, 'outline-paragraph-focus', focus(8), 'shared_presentation_outline_unavailable');
  await response(outlineMutation('add', removed.version, restored));
  send(host, 'outline-paragraph-focus', focus(8));
  assert.deepEqual((await presentation(viewer, 9)).outlineTarget, currentTarget);

  const closed = once(viewer.socket, 'close', { signal: AbortSignal.timeout(4000) });
  await response(call(owner, path + '/share?email=' + encodeURIComponent(reader.email), 'DELETE'));
  assert.equal((await closed)[0], 1008);
  assert.equal((await call(reader, path)).status, 404);
  assert.deepEqual(await scene(), beforeRemove);
});

const frameFeatures = ['presentationOutline', 'presentationOutlineParagraphs', 'presentationOutlineFrames',
  'presentationOutlineFocus', 'presentationOutlineParagraphFocus', 'presentationOutlineFrameFocus'];

async function frameFixture(t, withChild = false) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const connections = [];
  t.after(async () => {
    try { await Promise.all(connections.map(connection => connection.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, reader] = await Promise.all(['Lou Origine', 'Ari Lecture'].map(name => account(app.url, name)));
  const headers = { 'X-Canevif-Account': owner.id, 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' };
  const call = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body, headers });
  const start = { id: randomUUID(), type: 'frame', text: 'Départ', x: -610, y: 120, w: 440, h: 270 };
  const area = { ...start, id: randomUUID(), text: 'Zone à montrer', x: 120 };
  const paragraph = { id: randomUUID(), type: 'text', text: 'Conclusion', x: 100, y: -200, w: 160, h: 70 };
  const objects = [start, area, paragraph];
  if (withChild) objects.push({ ...paragraph, id: randomUUID(), text: 'Contenu de la zone', x: 180, y: 150, frameParentId: area.id });
  const { board } = await response(call('/api/boards/import', 'POST', { name: 'Zone en présentation', objects }), 201);
  const path = '/api/boards/' + board.id;
  await response(call(path + '/share', 'POST', { email: reader.email, role: 'viewer' }));
  async function connect(actor, features = frameFeatures, pin = true) {
    const query = features.map(name => [name, '1']);
    if (pin) query.push(['account', actor.id]);
    const client = connectBoard(app.url, board.id, actor.cookie, query);
    connections.push(client);
    await client.open;
    return { ...client, snapshot: await client.next(message => message.type === 'snapshot') };
  }
  const [host, viewer] = await Promise.all([connect(owner), connect(reader)]);
  const { draftScope } = host.snapshot;
  const scene = () => response(call(path));
  const readOutline = async () => (await response(call(path + '/presentation-outline'))).outline;
  async function edit(action, object = area) {
    const { outline } = await response(call(path + '/presentation-outline', 'PATCH', {
      draftScope, action, objectId: object.id, ...(action === 'add' && { kind: object.type }),
      expectedVersion: (await readOutline()).version, observedRevision: (await scene()).revision,
    }));
    return outline.steps.find(step => step.id === object.id);
  }
  async function write(kind, patch) {
    const op = { id: randomUUID(), objectId: area.id, kind, patch,
      ...(patch?.frameParentId && { expectedFrameLayout: { x: area.x, y: area.y, parentId: null } }) };
    host.send({ type: 'op', draftScope, op });
    const commit = await host.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(commit.type, 'op', commit.code);
    return commit.revision;
  }
  const target = await edit('add');
  send(host, 'start');
  const opened = await presentation(host, 0);
  assert.deepEqual(opened.frameIds, [start.id, area.id]);
  const { id } = opened;
  const focus = (step, pin = target) => ({ id, step, objectId: pin.id, generation: pin.generation });
  return { host, viewer, owner, reader, connect, edit, write, scene, readOutline, path, call, target, paragraph, id, focus };
}

test('only fully negotiated clients receive a pinned area and the interlude preserves the current frame', async t => {
  const { host, viewer, owner, reader, connect, edit, scene, readOutline, target, paragraph, id, focus } = await frameFixture(t, true);
  assert.equal(host.snapshot.presentationOutlineFrameFocus, true);
  const legacy = await connect(reader, frameFeatures.slice(0, -1));
  assert.equal(legacy.snapshot.presentationOutlineFrameFocus, undefined);
  for (const omitted of frameFeatures.slice(0, -1)) {
    const partial = await connect(reader, frameFeatures.filter(name => name !== omitted));
    assert.equal(partial.snapshot.presentationOutlineFrameFocus, undefined);
    await partial.close();
  }
  assert.equal((await connect(reader, frameFeatures, false)).snapshot.presentationOutlineFrameFocus, undefined);
  const duplicate = await connect(reader, [...frameFeatures, 'presentationOutlineFrameFocus']);
  assert.equal(duplicate.snapshot.presentationOutlineFrameFocus, undefined);
  const text = await edit('add', paragraph);
  const before = await scene();
  const outline = await readOutline();
  const initial = await presentation(viewer, 0);
  const canvas = step => ({ ...initial, canvas: true, step });
  const unavailable = 'shared_presentation_outline_unavailable';
  await expectRejection(host, 'outline-frame-focus', focus(0), unavailable);
  send(host, 'mode', { id, step: 0, mode: 'canvas' });
  assert.deepEqual(await presentation(viewer, 1), canvas(1));
  await expectRejection(await connect(owner), 'outline-frame-focus', focus(1), 'shared_presentation_host_required');
  await expectRejection(viewer, 'outline-frame-focus', { ...focus(1), draftScope: host.snapshot.draftScope }, 'forbidden');
  await expectRejection(host, 'outline-frame-focus', { ...focus(1), x: 12 }, 'invalid_request');
  await expectRejection(host, 'outline-frame-focus', { ...focus(1), generation: 1.5 }, 'invalid_request');
  await expectRejection(host, 'outline-frame-focus', { ...focus(1), generation: target.generation + 1 }, unavailable);
  await expectRejection(host, 'outline-frame-focus', focus(1, text), unavailable);
  await expectRejection(host, 'outline-paragraph-focus', focus(1), unavailable);
  send(host, 'outline-paragraph-focus', focus(1, text));
  assert.deepEqual((await presentation(legacy, 2)).outlineTarget, { ...text, sourceRevision: before.revision });
  send(host, 'outline-frame-focus', focus(2));
  assert.equal(target.kind, 'frame');
  const focused = { ...canvas(3), outlineTarget: { ...target, sourceRevision: before.revision } };
  assert.deepEqual(await presentation(viewer, 3), focused);
  assert.deepEqual(await presentation(host, 3), { ...focused, canControl: true });
  assert.deepEqual(await presentation(legacy, 3), canvas(3));
  assert.deepEqual(await presentation(duplicate, 3), canvas(3));
  await expectRejection(host, 'outline-frame-focus', focus(2), 'shared_presentation_changed');
  assert.deepEqual(await presentation(await connect(reader), 3), focused);
  assert.deepEqual(await presentation(await connect(reader, frameFeatures.slice(0, -1)), 3), canvas(3));
  send(host, 'mode', { id, step: 3, mode: 'frames' });
  for (const client of [viewer, legacy]) assert.deepEqual(await presentation(client, 4), { ...initial, step: 4 });
  assert.deepEqual(await readOutline(), outline);
  assert.deepEqual(await scene(), before);
});

test('area focus expires on loss of visibility, unpinning, deletion and reuse of its identifier', async t => {
  const { host, viewer, reader, connect, edit, write, scene, readOutline, path, call, target, id, focus } = await frameFixture(t);
  const { draftScope } = host.snapshot;
  send(host, 'mode', { id, step: 0, mode: 'canvas' });
  const canvas = await presentation(viewer, 1);
  let step = canvas.step;
  async function present(pin = target) {
    send(host, 'outline-frame-focus', focus(step, pin));
    const shown = await presentation(viewer, ++step);
    assert.deepEqual(shown.outlineTarget, { ...pin, sourceRevision: (await scene()).revision });
  }
  async function cleared(expected = canvas, pin = target) {
    assert.deepEqual(await presentation(viewer, ++step), { ...expected, step });
    await expectRejection(host, 'outline-frame-focus', focus(step, pin), 'shared_presentation_outline_unavailable');
  }
  await present();
  await write('update', { opacity: 0 });
  await cleared();
  await write('update', { opacity: 1 });
  await present();
  await write('update', { w: 0 });
  await cleared();
  await write('update', { w: 440 });
  await present();
  const setBounds = (expectedVersion, bounds) => response(call(path + '/appearance/canvas-bounds', 'PATCH',
    { draftScope, expectedVersion, bounds }));
  await setBounds(0, { width: 1000, height: 900 });
  await cleared();
  await setBounds(1, null);
  await present();
  // Le cadre peut être ailleurs qu’à l’origine : seule compte la place de la zone dedans.
  const size = { width: 1000, height: 900 };
  await setBounds(2, { ...size, x: -9000, y: 9000 });
  await cleared();
  const { x, y, w, h } = (await scene()).objects.find(object => object.id === target.id);
  await setBounds(3, { ...size, x: Math.round(x + w / 2), y: Math.round(y + h / 2) });
  await present();
  await setBounds(4, null);
  await edit('remove');
  await cleared();
  await edit('add');
  await present();
  const deletion = await write('delete');
  await cleared({ ...canvas, count: 1 });
  await response(call(path + '/history/' + deletion, 'POST', { draftScope, operationId: randomUUID() }));
  // Remise telle quelle, la zone retrouve son étape sous une nouvelle création : l’ancienne ne se montre plus.
  const [fresh] = (await readOutline()).steps;
  assert.notEqual(fresh.generation, target.generation);
  await expectRejection(host, 'outline-frame-focus', focus(step), 'shared_presentation_outline_unavailable');
  await present(fresh);
  await write('update', { frameParentId: canvas.frameId });
  await cleared({ ...canvas, count: 1 }, fresh);
  assert.deepEqual(await presentation(await connect(reader), step), { ...canvas, step, count: 1 });
});

test('area focus ends on handoff and a host without frame focus support cannot issue it', async t => {
  const { host, reader, connect, path, call, id, focus, target } = await frameFixture(t);
  const grant = role => response(call(path + '/share', 'POST', { email: reader.email, role }));
  await grant('editor');
  const legacy = await connect(reader, frameFeatures.slice(0, -1));
  assert.equal(legacy.snapshot.presentationOutlineFrames, true);
  assert.equal(legacy.snapshot.presentationOutlineParagraphFocus, true);
  assert.equal(legacy.snapshot.presentationOutlineFrameFocus, undefined);
  send(host, 'mode', { id, step: 0, mode: 'canvas' });
  await presentation(host, 1);
  send(host, 'outline-frame-focus', focus(1));
  const shown = await presentation(host, 2);
  assert.equal(shown.outlineTarget.id, target.id);
  send(host, 'handoff', { id, step: 2, targetUserId: reader.id });
  const { offer } = await legacy.next(message => message.type === 'shared-presentation-offer' && message.offer?.sessionId === id);
  send(legacy, 'accept', { id, offerId: offer.id });
  const transferred = await presentation(host, 3);
  assert.equal(transferred.host.id, reader.id);
  assert.equal(transferred.canvas, true);
  assert.equal(Object.hasOwn(transferred, 'outlineTarget'), false);
  await expectRejection(host, 'outline-frame-focus', focus(3), 'shared_presentation_host_required');
  await expectRejection(legacy, 'outline-frame-focus', focus(3), 'shared_presentation_outline_unavailable');
  await grant('viewer');
  await host.next(message => message.type === 'shared-presentation' && message.presentation === null);
  await expectRejection(legacy, 'outline-frame-focus', focus(3), 'forbidden');
});
