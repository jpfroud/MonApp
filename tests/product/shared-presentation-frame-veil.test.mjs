import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const feature = 'presentationOutlineFrameVeil';
const earlierFeatures = ['presentationVeil', 'presentationComments', 'presentationOutline', 'presentationOutlineParagraphs',
  'presentationOutlineFrames', 'presentationOutlineFocus', 'presentationOutlineParagraphFocus', 'presentationOutlineFrameFocus'];
const features = [...earlierFeatures, feature];

async function response(promise, expected = 200) {
  const { status, data } = await promise;
  assert.equal(status, expected, data?.code);
  return data;
}

function send(client, action, fields = {}) {
  client.send({ type: `shared-presentation-${action}`, draftScope: client.snapshot.draftScope, ...fields });
}

function presentation(client, step) {
  return client.next(frame => frame.type === 'shared-presentation' && frame.presentation?.step === step)
    .then(frame => frame.presentation);
}

function rejectsCommand(client, action, fields, code) {
  // Subscribe to the next response even when the previous command returned the same error.
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.socket.off('message', receive);
      reject(new Error(`WebSocket error timed out: ${code}`));
    }, 4_000);
    function receive(raw) {
      const frame = JSON.parse(String(raw));
      if (frame.type !== 'error') return;
      clearTimeout(timer);
      client.socket.off('message', receive);
      try { assert.equal(frame.code, code); resolve(); } catch (error) { reject(error); }
    }
    client.socket.on('message', receive);
    send(client, action, fields);
  });
}

const stepOf = ({ id, step }) => ({ id, step });
const targetOf = (state, { id: objectId, generation }) => ({ ...stepOf(state), objectId, generation });

async function fixture(t, launch = startServer) {
  const database = await temporaryDatabase();
  const app = await launch(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, reader] = await Promise.all(['Lou Présentation', 'Sam Relève', 'Ari Lecture'].map(name => account(app.url, name)));
  const call = (path, method, body) => request(app.url, path, { cookie: owner.cookie, method, body,
    headers: { 'X-Canevif-Account': owner.id, 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' } });
  const [start, reveal, omitted] = ['Ouverture', 'Révélation', 'Annexe'].map((text, index) => ({
    id: randomUUID(), type: 'frame', text, x: index * 480, y: 0, w: 420, h: 270,
  }));
  const { board } = await response(call('/api/boards/import', 'POST', {
    name: 'Zone sous voile', objects: [start, reveal, omitted],
    presentationSequence: [start, reveal, omitted].map(({ id }) => ({ id, omitted: id === omitted.id })),
  }), 201);
  const path = `/api/boards/${board.id}`;
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    await response(call(`${path}/share`, 'POST', { email: member.email, role }));
  }
  async function connect(actor, flags = features, pinnedAccount = true) {
    const query = flags.map(flag => [flag, '1']);
    if (pinnedAccount) query.push(['account', actor.id]);
    const client = connectBoard(app.url, board.id, actor.cookie, query);
    sockets.push(client);
    const states = [];
    client.socket.on('message', raw => {
      const frame = JSON.parse(String(raw));
      if (frame.type === 'shared-presentation') states.push(frame.presentation);
    });
    await client.open;
    return { ...client, states, snapshot: await client.next(frame => frame.type === 'snapshot') };
  }
  const scene = async () => {
    const { revision, objects } = await response(call(path));
    return { revision, objects };
  };
  const readOutline = async () => (await response(call(`${path}/presentation-outline`))).outline;
  async function pin(client, object) {
    const { outline } = await response(call(`${path}/presentation-outline`, 'PATCH', {
      draftScope: client.snapshot.draftScope, action: 'add', kind: 'frame', objectId: object.id,
      expectedVersion: (await readOutline()).version, observedRevision: (await scene()).revision,
    }));
    return outline.steps.find(step => step.id === object.id);
  }
  return { owner, editor, reader, start, reveal, omitted, path, call, scene, readOutline, pin, connect };
}

test('a pinned deck frame is presented under veil in one step and remains veiled through handoff', async t => {
  const f = await fixture(t);
  const [host, viewer, successor] = await Promise.all([
    f.connect(f.owner), f.connect(f.reader, earlierFeatures), f.connect(f.editor, earlierFeatures),
  ]);
  assert.equal(host.snapshot.presentationOutlineFrameVeil, true);
  assert.equal(viewer.snapshot.presentationOutlineFrameVeil, undefined);
  const pinned = await f.pin(host, f.reveal);
  const before = await f.scene();
  const outline = await f.readOutline();
  send(host, 'start');
  const opened = await presentation(host, 0);
  assert.deepEqual(opened.frameIds, [f.start.id, f.reveal.id]);
  send(host, 'comments', { ...stepOf(opened), enabled: true });
  const discussion = await presentation(viewer, 1);
  assert.equal(discussion.commentsAvailable, true);
  send(host, 'mode', { ...stepOf(discussion), mode: 'canvas' });
  const canvas = await presentation(viewer, 2);
  send(host, 'outline-frame-focus', targetOf(canvas, pinned));
  const focused = await presentation(viewer, 3);
  assert.deepEqual(focused.outlineTarget, { ...pinned, sourceRevision: before.revision });

  send(host, 'frame-under-veil', targetOf(focused, pinned));
  const veiled = await presentation(viewer, 4);
  assert.deepEqual(veiled, { id: opened.id, step: 4, frameId: f.reveal.id, index: 1, count: 2, veiled: true, host: opened.host });
  assert.deepEqual(await presentation(host, 4), { ...veiled, canControl: true, veilSupported: true, commentsSupported: true });
  const [late, legacy] = await Promise.all([f.connect(f.reader, ['presentationVeil']), f.connect(f.reader, [])]);
  assert.deepEqual(await presentation(late, 4), veiled);
  send(host, 'handoff', { ...stepOf(veiled), targetUserId: f.editor.id });
  const { offer } = await successor.next(frame => frame.type === 'shared-presentation-offer' && frame.offer?.sessionId === veiled.id);
  send(successor, 'accept', { id: veiled.id, offerId: offer.id });
  const handedOff = await presentation(successor, 5);
  assert.equal(handedOff.frameId, f.reveal.id);
  assert.equal(handedOff.veiled, true);
  assert.equal(handedOff.canControl, true);
  assert.deepEqual(legacy.states, []);
  send(successor, 'veil', { ...stepOf(handedOff), veiled: false });
  const revealed = await presentation(legacy, 6);
  assert.deepEqual(revealed, { id: opened.id, step: 6, frameId: f.reveal.id, index: 1, count: 2, host: handedOff.host });
  assert.deepEqual(await presentation(viewer, 6), revealed);
  assert.deepEqual(viewer.states.map(state => state.step), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(await f.scene(), before);
  assert.deepEqual(await f.readOutline(), outline);
  send(successor, 'mode', { ...stepOf(revealed), mode: 'canvas' });
  const resumed = await presentation(successor, 7);
  await rejectsCommand(successor, 'frame-under-veil', targetOf(resumed, pinned), 'shared_presentation_outline_unavailable');
});

test('frame under veil requires the current host, a compatible audience and the pinned incarnation in the active deck', async t => {
  const f = await fixture(t);
  const [host, sibling, legacy] = await Promise.all([
    f.connect(f.owner), f.connect(f.owner, [...features, feature]), f.connect(f.reader, []),
  ]);
  assert.equal(sibling.snapshot.presentationOutlineFrameVeil, undefined);
  for (const peer of [await f.connect(f.reader, features, false), await f.connect(f.reader, features.filter(flag => flag !== 'presentationVeil'))]) {
    assert.equal(peer.snapshot.presentationOutlineFrameVeil, undefined);
    await peer.close();
  }
  const pinned = await f.pin(host, f.reveal);
  const outsideDeck = await f.pin(host, f.omitted);
  send(host, 'start');
  const opened = await presentation(host, 0);
  const unavailable = 'shared_presentation_outline_unavailable';
  const reject = (fields, code, client = host) => rejectsCommand(client, 'frame-under-veil', fields, code);
  await reject(targetOf(opened, pinned), unavailable);
  send(host, 'mode', { ...stepOf(opened), mode: 'canvas' });
  const canvas = await presentation(host, 1);
  await reject(targetOf(canvas, pinned), 'shared_presentation_host_required', sibling);
  await reject(targetOf(opened, pinned), 'shared_presentation_changed');
  await reject({ ...targetOf(canvas, pinned), generation: pinned.generation + 1 }, unavailable);
  await reject(targetOf(canvas, outsideDeck), 'shared_presentation_frame_unavailable');
  await reject(targetOf(canvas, pinned), 'shared_presentation_veil_incompatible');
  await presentation(legacy, 1);
  assert.deepEqual(legacy.states.map(state => state.step), [0, 1]);

  const deletion = { kind: 'delete', id: randomUUID(), objectId: f.reveal.id };
  const { draftScope } = host.snapshot;
  host.send({ type: 'op', draftScope, op: deletion });
  const deleted = await host.next(frame => frame.op?.id === deletion.id || frame.opId === deletion.id);
  assert.equal(deleted.type, 'op', deleted.code);
  const pruned = await presentation(host, 2);
  assert.deepEqual(pruned.frameIds, [f.start.id]);
  await response(f.call(`${f.path}/history/${deleted.revision}`, 'POST', { draftScope, operationId: randomUUID() }));
  const restored = await f.pin(host, f.reveal);
  assert.notEqual(restored.generation, pinned.generation);
  await reject(targetOf(pruned, pinned), unavailable);
  await reject(targetOf(pruned, restored), 'shared_presentation_frame_unavailable');
  assert.equal(host.states.every(state => state.step <= 2 && !state.veiled), true);
});

const predecessor = process.env.CANEVIF_FRAME_VEIL_PREVIOUS_SERVER;

test('the previous server leaves the frame-under-veil capability absent and still supports the ordinary veil', {
  skip: predecessor ? false : 'Set CANEVIF_FRAME_VEIL_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const { createCanevifServer } = await import(pathToFileURL(predecessor).href);
  const f = await fixture(t, async (dbPath, options) => {
    const app = createCanevifServer({ dbPath, authRateLimit: false, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  });
  const host = await f.connect(f.owner);
  assert.equal(host.snapshot.presentationOutlineFrameFocus, true);
  assert.equal(host.snapshot.presentationOutlineFrameVeil, undefined);
  send(host, 'start');
  const opened = await presentation(host, 0);
  assert.equal(opened.veilSupported, true);
  send(host, 'veil', { ...stepOf(opened), veiled: true });
  const veiled = await presentation(host, 1);
  assert.equal(veiled.frameId, opened.frameId);
  assert.equal(veiled.veiled, true);
});

test('presenting a frame under veil covers everyone even while the database refuses to keep it', async t => {
  let path;
  const f = await fixture(t, (file, settings) => { path = file; return startServer(file, settings); });
  const [host, viewer] = await Promise.all([f.connect(f.owner), f.connect(f.reader, earlierFeatures)]);
  const pinned = await f.pin(host, f.reveal);
  send(host, 'start');
  send(host, 'mode', { ...stepOf(await presentation(host, 0)), mode: 'canvas' });
  const canvas = await presentation(viewer, 1);
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  db.exec('ALTER TABLE live_workshops RENAME TO live_workshops_away');
  try {
    send(host, 'frame-under-veil', targetOf(canvas, pinned));
    assert.equal((await presentation(viewer, 2)).veiled, true);
  } finally { db.exec('ALTER TABLE live_workshops_away RENAME TO live_workshops'); }
});
