import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const capability = [['presentationVeil', '1']];
const field = state => ({ id: state.id, step: state.step });
const states = client => client.frames.filter(frame => frame.type === 'shared-presentation');

function command(client, name, input = {}, scope = client.scope) {
  client.send({ type: `shared-presentation-${name}`, ...input, draftScope: scope });
}

function presentation(client, predicate) {
  return client.next(frame => frame.type === 'shared-presentation' && predicate(frame.presentation)).then(frame => frame.presentation);
}

async function error(client, code, invoke) {
  const pending = client.after(frame => frame.type === 'error' && frame.code === code);
  invoke();
  await pending;
}

async function fixture(t, editorRole = 'editor') {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); await app.close(); }
    finally { await database.close(); }
  });
  const [owner, editor, viewer] = await Promise.all(['Alix', 'Nora', 'Ciel'].map(name => account(app.url, name)));
  const deck = ['Introduction', 'Révélation'].map((text, index) => ({
    id: randomUUID(), type: 'frame', text, x: index * 480, y: 0, w: 420, h: 270,
  }));
  const imported = await request(app.url, '/api/boards/import', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Présentation de recette', objects: deck },
  });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [member, role] of [[editor, editorRole], [viewer, 'viewer']]) {
    assert.equal((await request(app.url, `${path}/share`, {
      cookie: owner.cookie, method: 'POST', body: { email: member.email, role },
    })).status, 200);
  }
  async function open(user, query = capability, target = boardId) {
    const client = connectBoard(app.url, target, user.cookie, query);
    sockets.push(client);
    const frames = [];
    const messages = new EventEmitter();
    client.socket.on('message', raw => { frames.push(JSON.parse(raw.toString())); messages.emit('frame'); });
    async function after(match, index = frames.length) {
      const signal = AbortSignal.timeout(4000);
      for (;;) {
        const found = frames.slice(index).find(match);
        if (found) return found;
        await once(messages, 'frame', { signal });
      }
    }
    await client.open;
    const snapshot = await after(frame => frame.type === 'snapshot', 0);
    return { ...client, frames, after, snapshot, scope: snapshot.draftScope ?? randomUUID() };
  }
  return { owner, editor, viewer, deck, open, read: () => request(app.url, path, { cookie: owner.cookie }),
    setEditorRole: role => request(app.url, `${path}/share`, {
      cookie: owner.cookie, method: 'POST', body: { email: editor.email, role },
    }),
    changeComment: (actor, id, body) => request(app.url, `${path}/comments/${id}`, {
      cookie: actor.cookie, method: 'PATCH', body,
    }),
    anotherBoard: () => request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Salle séparée' } }) };
}

async function fence(client) {
  const op = { id: randomUUID(), kind: 'delete', objectId: randomUUID() };
  const observed = client.after(frame => frame.type === 'error' && frame.opId === op.id && frame.code === 'write_scope_changed');
  client.send({ type: 'op', op, draftScope: randomUUID() });
  await observed;
}

test('a live veil is scoped to the current host and room, is preserved on handoff and changes no board revision', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const secondRoom = await f.anotherBoard();
  assert.equal(secondRoom.status, 201);
  const [host, editor, audience, outside] = await Promise.all([
    f.open(f.owner), f.open(f.editor), f.open(f.viewer), f.open(f.owner, capability, secondRoom.data.board.id),
  ]);
  const sendVeil = (client, state, veiled) => command(client, 'veil', { ...field(state), veiled });
  command(host, 'start');
  const started = await presentation(host, state => state?.step === 0);
  assert.equal(started.veilSupported, true);
  assert.equal(started.veiled, undefined);
  const firstAudience = await presentation(audience, state => state?.step === 0);
  assert.equal(firstAudience.veilSupported, undefined);
  await error(audience, 'forbidden', () => sendVeil(audience, started, true));
  await error(editor, 'shared_presentation_host_required', () => sendVeil(editor, started, true));
  await error(host, 'write_scope_changed', () => command(host, 'veil', { ...field(started), veiled: true }, randomUUID()));
  await error(host, 'shared_presentation_changed', () => sendVeil(host, { ...started, step: 7 }, true));
  await error(host, 'invalid_request', () => sendVeil(host, started, 'true'));

  sendVeil(host, started, true);
  const veiled = await presentation(audience, state => state?.step === 1);
  assert.equal(veiled.veiled, true);
  assert.equal(veiled.frameId, f.deck[0].id);
  await presentation(host, state => state?.step === 1);
  const noOpAck = host.after(frame => frame.type === 'shared-presentation' && frame.presentation?.step === 1);
  sendVeil(host, veiled, true);
  await noOpAck;
  await error(host, 'shared_presentation_veiled', () => command(host, 'mode', { ...field(veiled), mode: 'canvas' }));
  command(host, 'frame', { ...field(veiled), frameId: f.deck[1].id });
  const moved = await presentation(audience, state => state?.step === 2);
  assert.equal(moved.veiled, true);
  assert.equal(moved.frameId, f.deck[1].id);
  command(host, 'handoff', { ...field(moved), targetUserId: f.editor.id });
  const { offer } = await editor.next(frame => frame.type === 'shared-presentation-offer' && frame.offer?.sessionId === moved.id);
  command(editor, 'accept', { id: moved.id, offerId: offer.id });
  const accepted = await presentation(editor, state => state?.step === 3 && state.canControl);
  assert.equal(accepted.veilSupported, true);
  assert.equal(accepted.veiled, true);
  assert.equal(accepted.frameId, moved.frameId);
  await error(host, 'shared_presentation_host_required', () => sendVeil(host, accepted, false));
  sendVeil(editor, accepted, false);
  const revealed = await presentation(audience, state => state?.step === 4);
  assert.equal(revealed.veiled, undefined);
  assert.equal(revealed.frameId, moved.frameId);
  assert.deepEqual(states(audience).map(frame => frame.presentation.step), [0, 1, 2, 3, 4]);
  await fence(outside);
  assert.deepEqual(states(outside), []);
  const snapshot = (await f.read()).data;
  assert.equal(snapshot.revision, host.snapshot.revision);
  assert.deepEqual(snapshot.objects, host.snapshot.objects);
});

test('legacy peers are excluded from a veiled presentation and resume the supported protocol after reveal', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const [host, legacy] = await Promise.all([f.open(f.owner), f.open(f.editor, [...capability, ...capability])]);
  command(host, 'start');
  const started = await presentation(host, state => state?.step === 0);
  await presentation(legacy, state => state?.step === 0);
  await error(host, 'shared_presentation_veil_incompatible', () => command(host, 'veil', { ...field(started), veiled: true }));
  const legacyGone = host.after(frame => frame.type === 'presence' && !frame.peers.some(peer => peer.userId === f.editor.id));
  await legacy.close();
  await legacyGone;
  command(host, 'veil', { ...field(started), veiled: true });
  const veiled = await presentation(host, state => state?.step === 1 && state.veiled);
  const [laterLegacy, laterCurrent] = await Promise.all([f.open(f.editor, []), f.open(f.viewer)]);
  const lateView = await presentation(laterCurrent, state => state?.id === veiled.id);
  assert.equal(lateView.veiled, true);
  await error(host, 'shared_presentation_target_unavailable', () => command(host, 'handoff', { ...field(veiled), targetUserId: f.editor.id }));
  const [compatibleSibling, unrelatedLegacy] = await Promise.all([f.open(f.editor), f.open(f.viewer, [])]);
  await presentation(compatibleSibling, state => state?.id === veiled.id && state.veiled);
  command(host, 'handoff', { ...field(veiled), targetUserId: f.editor.id });
  const { offer: firstOffer } = await compatibleSibling.next(frame => frame.type === 'shared-presentation-offer' && frame.offer?.sessionId === veiled.id);
  command(host, 'frame', { ...field(veiled), frameId: f.deck[1].id });
  const moved = await presentation(laterCurrent, state => state?.step === 2);
  assert.equal(moved.veiled, true);
  await fence(laterLegacy);
  assert.deepEqual(states(laterLegacy), []);
  assert.equal(laterLegacy.frames.some(frame => frame.type === 'shared-presentation-offer'), false);
  command(host, 'veil', { ...field(moved), veiled: false });
  const revealed = await presentation(laterLegacy, state => state?.step === 3);
  assert.equal(revealed.frameId, moved.frameId);
  assert.equal(revealed.veiled, undefined);
  assert.equal(revealed.veilSupported, undefined);
  const matchesOffer = frame => frame.type === 'shared-presentation-offer' && frame.offer?.id === firstOffer.id;
  const resumedOffer = await laterLegacy.next(matchesOffer);
  assert.equal(resumedOffer.offer.sessionId, firstOffer.sessionId);
  assert.ok(resumedOffer.offer.expiresInMs <= firstOffer.expiresInMs);
  assert.ok(laterLegacy.frames.findIndex(frame => matchesOffer(frame)) > laterLegacy.frames.findIndex(frame => frame.presentation?.step === 3));

  const legacyAfterReveal = await f.open(f.editor, []);
  await presentation(legacyAfterReveal, state => state?.step === 3);
  await legacyAfterReveal.next(matchesOffer);
  await presentation(host, state => state?.step === 3);
  const noOpAck = host.after(frame => frame.type === 'shared-presentation' && frame.presentation?.step === 3);
  command(host, 'veil', { ...field(revealed), veiled: false });
  await noOpAck;
  await Promise.all([laterLegacy, legacyAfterReveal, compatibleSibling, unrelatedLegacy].map(fence));
  for (const recipient of [laterLegacy, legacyAfterReveal, compatibleSibling]) {
    assert.equal(recipient.frames.filter(matchesOffer).length, 1);
  }
  assert.equal(unrelatedLegacy.frames.some(matchesOffer), false);

  command(laterLegacy, 'accept', { id: firstOffer.sessionId, offerId: firstOffer.id });
  const accepted = await presentation(laterLegacy, state => state?.step === 4 && state.canControl);
  assert.equal(accepted.frameId, moved.frameId);
  assert.equal(accepted.veilSupported, undefined);
  await error(compatibleSibling, 'shared_presentation_offer_changed', () => command(compatibleSibling, 'accept', {
    id: firstOffer.sessionId, offerId: firstOffer.id,
  }));
});


test('presentation comments are frame-scoped, hidden from legacy clients and reset before revealing a slide', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const supported = [...capability, ['presentationComments', '1']];
  const [host, successor, viewer, legacyOwner] = await Promise.all([
    f.open(f.owner, supported), f.open(f.editor, supported), f.open(f.viewer, supported), f.open(f.owner),
  ]);
  const setComments = (client, state, enabled) => command(client, 'comments', { ...field(state), enabled });
  command(host, 'start');
  const started = await presentation(host, state => state?.step === 0);
  assert.equal(started.commentsSupported, true);
  assert.equal(started.commentsAvailable, undefined);
  await error(viewer, 'forbidden', () => setComments(viewer, started, true));
  await error(successor, 'shared_presentation_host_required', () => setComments(successor, started, true));
  await error(host, 'invalid_request', () => setComments(host, started, 'true'));

  setComments(host, started, true);
  let current = await presentation(viewer, state => state?.step === 1);
  assert.equal(current.commentsAvailable, true);
  assert.equal(current.commentsSupported, undefined);
  const legacyView = await presentation(legacyOwner, state => state?.step === 1);
  assert.equal(legacyView.commentsAvailable, undefined);
  await error(host, 'shared_presentation_changed', () => setComments(host, started, false));

  command(host, 'frame', { ...field(current), frameId: f.deck[1].id });
  current = await presentation(viewer, state => state?.step === 2);
  assert.equal(current.frameId, f.deck[1].id);
  assert.equal(current.commentsAvailable, undefined);
  setComments(host, current, true);
  current = await presentation(viewer, state => state?.step === 3);
  assert.equal(current.commentsAvailable, true);
  command(host, 'veil', { ...field(current), veiled: true });
  current = await presentation(viewer, state => state?.step === 4);
  assert.equal(current.veiled, true);
  assert.equal(current.commentsAvailable, undefined);
  await error(host, 'shared_presentation_comments_unavailable', () => setComments(host, current, true));
  command(host, 'veil', { ...field(current), veiled: false });
  current = await presentation(viewer, state => state?.step === 5);
  assert.equal(current.commentsAvailable, undefined);
  setComments(host, current, true);
  current = await presentation(viewer, state => state?.step === 6 && state.commentsAvailable);

  command(host, 'handoff', { ...field(current), targetUserId: f.editor.id });
  let { offer } = await successor.next(frame => frame.type === 'shared-presentation-offer' && frame.offer?.sessionId === current.id);
  command(successor, 'accept', { id: current.id, offerId: offer.id });
  current = await presentation(successor, state => state?.step === 7 && state.canControl);
  assert.equal(current.commentsAvailable, true);
  await error(host, 'shared_presentation_host_required', () => setComments(host, current, false));
  command(successor, 'handoff', { ...field(current), targetUserId: f.owner.id });
  ({ offer } = await legacyOwner.next(frame => frame.type === 'shared-presentation-offer' && frame.offer?.sessionId === current.id));
  command(legacyOwner, 'accept', { id: current.id, offerId: offer.id });
  current = await presentation(legacyOwner, state => state?.step === 8 && state.canControl);
  const closed = await presentation(viewer, state => state?.step === 8);
  assert.equal(closed.commentsAvailable, undefined);
  assert.equal(current.commentsSupported, undefined);
  await error(legacyOwner, 'shared_presentation_comments_unavailable', () => setComments(legacyOwner, current, true));
  command(legacyOwner, 'stop', { id: current.id });
  await presentation(viewer, state => state === null);
  command(host, 'start');
  const restarted = await presentation(host, state => state?.step === 0 && state.id !== started.id);
  assert.equal(restarted.commentsAvailable, undefined);
  assert.equal((await f.read()).data.revision, host.snapshot.revision);
});


test('a participant can post one ordinary thread from the exact open frame and retry a lost receipt', { timeout: 14_000 }, async t => {
  const f = await fixture(t, 'commenter');
  const capabilities = [...capability, ['presentationComments', '1'], ['presentationCommentPosting', '1']];
  const pinned = actor => f.open(actor, [...capabilities, ['account', actor.id]]);
  const [host, writer, sibling, viewer, legacy, missingPin] = await Promise.all([
    pinned(f.owner), pinned(f.editor), pinned(f.editor), pinned(f.viewer),
    f.open(f.editor, [...capability, ['presentationComments', '1']]), f.open(f.editor, capabilities),
  ]);
  assert.equal(writer.snapshot.board.role, 'commenter');
  assert.equal(writer.snapshot.presentationIdle, true, 'the optional snapshot field confirms the absence of a resumable presentation');
  assert.equal(legacy.snapshot.presentationIdle, undefined);
  assert.equal(missingPin.snapshot.presentationIdle, undefined);
  command(host, 'start');
  const session = await presentation(host, state => state?.step === 0);
  command(host, 'comments', { ...field(session), enabled: true });
  const opened = await presentation(writer, state => state?.commentsAvailable);
  assert.equal(opened.commentsPosting, true);
  assert.equal((await presentation(legacy, state => state?.commentsAvailable)).commentsPosting, undefined);
  assert.equal((await presentation(missingPin, state => state?.commentsAvailable)).commentsPosting, undefined);

  const frame = { ...field(opened), frameId: opened.frameId };
  const view = (actor, open) => actor.send({ type: 'shared-presentation-comment-view', ...frame, open });
  const post = { type: 'shared-presentation-comment-post', ...frame, requestId: randomUUID(), text: 'Accent et emoji 🖍️' };
  const receive = (actor, patch = {}) => {
    const input = { ...post, ...patch };
    const receipt = actor.after(item => item.type === 'shared-presentation-comment-result' && item.requestId === input.requestId);
    actor.send(input);
    return receipt;
  };
  await error(viewer, 'forbidden', () => view(viewer, true));
  assert.equal((await receive(viewer)).accepted, false);
  await error(missingPin, 'shared_presentation_comments_unavailable', () => view(missingPin, true));
  assert.equal((await receive(writer)).code, 'shared_presentation_comments_unavailable');
  view(writer, true);
  assert.equal((await receive(sibling)).code, 'shared_presentation_comments_unavailable');
  assert.equal((await receive(writer, { frameId: f.deck[1].id })).code, 'shared_presentation_comments_unavailable');
  assert.equal((await receive(writer, { text: 'a'.repeat(4001) })).code, 'invalid_request');

  const receipt = await receive(writer);
  assert.deepEqual(receipt, { type: 'shared-presentation-comment-result', requestId: post.requestId, accepted: true });
  const thread = viewer.after(item => item.type === 'comment', 0);
  const { comment } = await thread;
  assert.equal(comment.objectId, f.deck[0].id);
  assert.equal(comment.parentId, null);
  assert.equal(comment.userId, f.editor.id);
  assert.equal(comment.text, post.text);
  assert.equal((await receive(writer)).accepted, true);
  assert.equal((await receive(writer, { text: 'Contenu différent' })).code, 'shared_presentation_comment_changed');
  const reconnected = await pinned(f.editor);
  assert.equal(reconnected.snapshot.presentationIdle, false);
  await presentation(reconnected, state => state?.id === opened.id && state.step === opened.step && state.commentsPosting);
  assert.equal((await receive(reconnected)).code, 'shared_presentation_comments_unavailable');
  view(reconnected, true);
  assert.equal((await receive(reconnected)).accepted, true, 'explicit replay after opening a new socket confirms the original');

  const resolved = await f.changeComment(f.owner, comment.id, { resolved: true });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.data.comment.version, 1);
  assert.equal((await receive(reconnected)).code, 'shared_presentation_comment_changed');
  const edited = await f.changeComment(f.editor, comment.id, { expectedVersion: 1, text: 'Commentaire mis à jour' });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.comment.version, 2);
  assert.equal((await receive(reconnected)).code, 'shared_presentation_comment_changed');

  const stateCount = states(writer).length;
  const readOnlySnapshot = writer.after(item => item.type === 'snapshot' && item.board.role === 'viewer');
  assert.equal((await f.setEditorRole('viewer')).status, 200);
  assert.equal((await readOnlySnapshot).presentationIdle, false);
  assert.equal((await receive(writer)).code, 'shared_presentation_comments_unavailable');
  const writeSnapshot = writer.after(item => item.type === 'snapshot' && item.board.role === 'commenter');
  assert.equal((await f.setEditorRole('commenter')).status, 200);
  assert.equal((await writeSnapshot).presentationIdle, false);
  assert.equal(states(writer).length, stateCount, 'role snapshots leave the presentation projection unchanged');
  assert.equal((await receive(writer)).code, 'shared_presentation_comments_unavailable', 'renewed rights require a newly opened panel');
  view(writer, true);
  view(writer, false);
  assert.equal((await receive(writer, { requestId: randomUUID() })).code, 'shared_presentation_comments_unavailable');
  view(writer, true);
  command(host, 'veil', { ...field(opened), veiled: true });
  await presentation(writer, state => state?.veiled);
  assert.equal((await receive(writer)).code, 'shared_presentation_comments_unavailable');
  assert.equal((await receive(writer, { requestId: randomUUID() })).code, 'shared_presentation_comments_unavailable');
  await presentation(viewer, state => state?.veiled);
  assert.deepEqual(viewer.frames.filter(item => item.type === 'comment').map(item => [item.comment.id, item.comment.version]),
    [0, 1, 2].map(version => [comment.id, version]), 'only creation, resolution and edit are broadcast');

  command(host, 'stop', { id: opened.id });
  await presentation(writer, state => state === null);
  assert.equal((await pinned(f.editor)).snapshot.presentationIdle, true);
  const oldHost = await f.open(f.owner, [...capability, ['presentationComments', '1'], ['account', f.owner.id]]);
  command(oldHost, 'start');
  const oldSession = await presentation(oldHost, state => state?.step === 0);
  command(oldHost, 'comments', { ...field(oldSession), enabled: true });
  const readOnly = await presentation(writer, state => state?.id === oldSession.id && state.commentsAvailable);
  assert.equal(readOnly.commentsPosting, undefined);

  const { data } = await f.read();
  assert.equal(data.revision, host.snapshot.revision);
  assert.deepEqual(data.comments, [edited.data.comment]);
});

test('comments posted from a presentation share the limit of the comments page', { timeout: 14_000 }, async t => {
  const f = await fixture(t, 'commenter');
  const open = actor => f.open(actor, [...capability, ['presentationComments', '1'], ['presentationCommentPosting', '1'], ['account', actor.id]]);
  const [host, writer] = [await open(f.owner), await open(f.editor)];
  command(host, 'start');
  command(host, 'comments', { ...field(await presentation(host, state => state?.step === 0)), enabled: true });
  const shown = await presentation(writer, state => state?.commentsAvailable);
  const place = { ...field(shown), frameId: shown.frameId };
  writer.send({ type: 'shared-presentation-comment-view', ...place, open: true });
  const post = () => {
    const requestId = randomUUID();
    const receipt = writer.after(item => item.type === 'shared-presentation-comment-result' && item.requestId === requestId);
    writer.send({ type: 'shared-presentation-comment-post', ...place, requestId, text: 'Avis' });
    return receipt;
  };
  assert.equal((await post()).accepted, true);
  const { data: { comments: [{ id }] } } = await f.read();
  for (let sent = 0; sent < 117; sent++) assert.notEqual((await f.changeComment(f.editor, id, { expectedVersion: 9, text: 'Encore' })).status, 429);
  assert.deepEqual([(await post()).accepted, (await post()).accepted, (await post()).code], [true, true, 'rate_limited']);
  assert.equal((await f.changeComment(f.editor, id, { expectedVersion: 0, text: 'Encore' })).status, 429);
  assert.equal((await f.read()).data.comments.length, 3);
});
