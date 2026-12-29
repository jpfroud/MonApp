import assert from 'node:assert/strict';
import { test } from 'node:test';
import { breakoutTypes, createBreakoutFrames } from '../../server/breakout-frames.mjs';
import { RequestError } from '../../server/validation.mjs';

const frames = ['frame-a', 'frame-b', 'frame-c'];
const roomDefinitions = frames.map((frameId, index) => ({ frameId, name: `Groupe ${index + 1}` }));

function fixture(schedule = callback => callback()) {
  const boards = new Map();
  const messages = new Map();
  const flushed = new Map();
  const controller = createBreakoutFrames({
    send(client, payload) {
      assert.equal(typeof payload, 'string');
      messages.get(client).push(JSON.parse(payload));
    },
    flushOperations(room) { flushed.set(room, (flushed.get(room) ?? 0) + 1); },
    editorScope(boardId, userId) { return boards.get(boardId).members.get(userId)?.scope ?? null; },
    editorRole(client, scope) {
      const rights = boards.get(client.boardId).members.get(client.session.user.id);
      if (!rights?.scope) throw new RequestError(403, 'forbidden', 'Lecture seule.');
      if (rights.scope !== scope || client.draftScope !== scope) throw new RequestError(403, 'write_scope_changed', 'Portée périmée.');
      return rights.role;
    },
    canFacilitate(boardId, userId) { return boards.get(boardId).members.get(userId)?.role === 'owner'; },
    readDeck(boardId) { return [...boards.get(boardId).frames].map(([id, generation]) => ({ id, generation })); },
    isLiveRootFrame(boardId, id, generation) { return boards.get(boardId).frames.get(id) === generation; },
  }, { schedule });

  function board(id) {
    const state = { clients: new Set(), clientsByUser: new Map(), privateRoundActive: false };
    const liveFrames = new Map(frames.map((frameId, index) => [frameId, index + 1]));
    const members = new Map();
    boards.set(id, { state, frames: liveFrames, members });

    function addUser(userId, role) {
      let rights = members.get(userId);
      if (!rights) {
        const scope = role === 'owner' || role === 'editor' ? `scope-${userId}-a` : null;
        rights = { role, scope };
        members.set(userId, rights);
      }
      const client = { boardId: id, room: state, session: { user: { id: userId, name: `Nom ${userId}` } },
        role: rights.role, draftScope: rights.scope ?? undefined, closed: false };
      messages.set(client, []);
      state.clients.add(client);
      if (!state.clientsByUser.has(userId)) state.clientsByUser.set(userId, new Set());
      state.clientsByUser.get(userId).add(client);
      controller.attach(client);
      return client;
    }

    function grant(userId, role, scope = null) {
      members.set(userId, { role, scope });
      for (const client of state.clientsByUser.get(userId) ?? []) {
        client.role = role;
        client.draftScope = scope ?? undefined;
      }
      controller.revalidate(state);
    }

    function detach(client) {
      client.closed = true;
      state.clients.delete(client);
      state.clientsByUser.get(client.session.user.id).delete(client);
      controller.detach(client);
    }

    function commit(op) {
      assert.equal(controller.affects(state, op), true);
      controller.sceneChanged(state, [{ op }]);
    }

    return { state, addUser, detach, grant, liveFrames, commit };
  }

  function command(client, type, details, time = 1000) {
    const input = { type, draftScope: client.draftScope ?? 'absent-scope', ...details };
    return controller.handle(client, input, Buffer.byteLength(JSON.stringify(input)), time);
  }

  return {
    board, command, controller, count: client => messages.get(client).length,
    latest: client => messages.get(client).at(-1)?.session,
    flushCount: room => flushed.get(room) ?? 0,
  };
}

function deferredFixture() {
  const publications = [];
  const harness = fixture((publish, delay) => {
    const publication = { publish, delay, canceled: false };
    publications.push(publication);
    return () => { publication.canceled = true; };
  });
  return { ...harness, publications };
}

test('breakout assigns only current editors, sends private controls to owner tabs and never to other boards', () => {
  const { board, command, count, latest } = fixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  const otherOwnerTab = room.addUser('owner', 'owner');
  const editor = room.addUser('editor', 'editor');
  const otherEditorTab = room.addUser('editor', 'editor');
  const unassigned = room.addUser('unassigned', 'editor');
  const reader = room.addUser('reader', 'viewer');
  const otherBoardEditor = board('other').addUser('editor', 'editor');
  assert.deepEqual([...breakoutTypes], ['breakout-start', 'breakout-join', 'breakout-leave', 'breakout-assign', 'breakout-stop']);

  const assignments = [{ userId: 'editor', frameId: frames[0] }];
  assert.throws(() => command(editor, 'breakout-start', { rooms: roomDefinitions, assignments }), { code: 'breakout_owner_required' });
  assert.throws(() => command(owner, 'breakout-start', { rooms: roomDefinitions, assignments: [{ userId: 'reader', frameId: frames[0] }] }),
    { code: 'breakout_editor_unavailable' });
  assert.throws(() => command(owner, 'breakout-start', { rooms: roomDefinitions, assignments: [...assignments, ...assignments] }), { code: 'breakout_invalid' });
  assert.equal(room.state.breakoutSession, undefined);
  command(owner, 'breakout-start', { rooms: roomDefinitions, assignments });

  const started = latest(owner);
  assert.deepEqual(latest(otherOwnerTab), started);
  assert.deepEqual(started, { id: started.id, rooms: roomDefinitions.map((definition, index) => ({ ...definition, count: Number(index === 0) })),
    host: { id: 'owner', name: 'Nom owner' }, frameId: null, canControl: true, assignments });
  assert.equal(latest(editor).frameId, frames[0]);
  assert.deepEqual(latest(otherEditorTab), latest(editor));
  assert.equal(latest(unassigned).frameId, null);
  assert.equal(Object.hasOwn(latest(editor), 'assignments'), false);
  assert.equal(Object.hasOwn(latest(editor), 'canControl'), false);
  assert.equal(count(otherBoardEditor) + count(reader), 0);

  const { id } = started;
  assert.throws(() => command(reader, 'breakout-join', { id, frameId: frames[0] }), { code: 'forbidden' });
  assert.throws(() => command(editor, 'breakout-assign', { id, userId: 'owner', frameId: frames[2] }), { code: 'breakout_owner_required' });
  assert.throws(() => command(editor, 'breakout-join', { id, frameId: frames[1], draftScope: 'old-scope' }), { code: 'write_scope_changed' });
  assert.throws(() => command(owner, 'breakout-stop', { id: 'old-session' }), { code: 'breakout_changed' });
  command(otherOwnerTab, 'breakout-assign', { id, userId: 'editor', frameId: frames[2] });
  assert.equal(latest(editor).frameId, frames[2]);
  assert.deepEqual(latest(editor).rooms.map(value => value.count), [0, 0, 1]);
  command(editor, 'breakout-join', { id, frameId: frames[1] });
  assert.equal(latest(otherEditorTab).frameId, frames[1]);
  assert.deepEqual(latest(owner).assignments, [{ userId: 'editor', frameId: frames[1] }]);
  const deliveries = count(owner);
  command(otherEditorTab, 'breakout-join', { id, frameId: frames[1] });
  assert.equal(count(owner), deliveries);
  command(editor, 'breakout-leave', { id });
  assert.equal(latest(otherEditorTab).frameId, null);
  assert.deepEqual(latest(owner).assignments, []);
});

test('breakout retains a reconnecting editor and clears assigned scope after downgrade or offline revoke', () => {
  const { board, command, count, latest } = fixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  const editor = room.addUser('editor', 'editor');
  command(owner, 'breakout-start', { rooms: roomDefinitions, assignments: [{ userId: 'editor', frameId: frames[1] }] });
  const { id } = latest(owner);

  room.detach(editor);
  const reconnected = room.addUser('editor', 'editor');
  assert.equal(latest(reconnected).frameId, frames[1]);
  assert.equal(latest(reconnected).rooms[1].count, 1);
  room.grant('editor', 'viewer');
  assert.equal(latest(reconnected), null);
  assert.deepEqual(latest(owner).assignments, []);
  const previous = count(reconnected);
  room.grant('editor', 'viewer');
  assert.equal(count(reconnected), previous);
  room.grant('editor', 'editor', 'scope-editor-b');
  assert.equal(latest(reconnected).frameId, null);
  command(owner, 'breakout-assign', { id, userId: 'editor', frameId: frames[0] });
  room.detach(reconnected);
  room.grant('editor', null);
  assert.deepEqual(latest(owner).assignments, []);
  room.grant('editor', 'editor', 'scope-editor-c');
  assert.equal(latest(room.addUser('editor', 'editor')).frameId, null);
});

test('breakout scrubs recreated or reparented frames and stops below two usable rooms', () => {
  const { board, command, controller, latest } = fixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  const editor = room.addUser('editor', 'editor');
  command(owner, 'breakout-start', { rooms: roomDefinitions, assignments: [{ userId: 'editor', frameId: frames[2] }] });
  const { id } = latest(owner);
  assert.equal(controller.affects(room.state, { kind: 'update', objectId: frames[2], patch: { text: 'Nouveau titre' } }), false);
  assert.equal(controller.affects(room.state, { kind: 'delete', objectId: 'unrelated' }), false);
  room.liveFrames.set(frames[2], 12);
  room.commit({ kind: 'create', object: { id: frames[2], type: 'frame' } });
  assert.equal(latest(editor).frameId, null);
  assert.deepEqual(latest(owner).rooms.map(room => room.frameId), frames.slice(0, 2));
  assert.throws(() => command(editor, 'breakout-join', { id, frameId: frames[2] }), { code: 'breakout_frame_unavailable' });
  room.liveFrames.delete(frames[0]);
  room.commit({ kind: 'update', objectId: frames[0], patch: { frameParentId: frames[1] } });
  assert.equal(latest(owner), null);
  assert.equal(latest(editor), null);
  assert.equal(room.state.breakoutSession, undefined);
});

test('breakout cannot overlap private or presented rounds and ends with the last owner or a scope change', () => {
  const { board, command, controller, latest } = fixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  const secondTab = room.addUser('owner', 'owner');
  const editor = room.addUser('editor', 'editor');
  const start = client => command(client, 'breakout-start', { rooms: roomDefinitions, assignments: [] });
  room.state.sharedPresentation = {};
  assert.throws(() => start(owner), { code: 'breakout_presentation_active' });
  room.state.sharedPresentation = undefined;
  room.state.privateRoundActive = true;
  assert.throws(() => start(owner), { code: 'breakout_private' });
  room.state.privateRoundActive = false;
  start(owner);
  const { id } = latest(editor);
  room.detach(owner);
  assert.equal(latest(editor).id, id);
  room.detach(secondTab);
  assert.equal(latest(editor), null);
  const newTab = room.addUser('owner', 'owner');
  start(newTab);
  assert.notEqual(latest(editor).id, id);
  room.grant('owner', 'owner', 'scope-owner-b');
  assert.equal(latest(editor), null);
  start(newTab);
  room.state.privateRoundActive = true;
  controller.revalidate(room.state);
  assert.equal(latest(editor), null);
});

test('breakout bounds messages, room and participant counts, and permits leaving a throttled session', () => {
  const { board, command, controller, flushCount, latest } = fixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  assert.throws(() => controller.handle(owner, { type: 'breakout-start' }, 100_000, 1000), { code: 'breakout_invalid' });
  assert.throws(() => command(owner, 'breakout-start', { rooms: [{ frameId: frames[0], name: 'Unique' }], assignments: [] }), { code: 'breakout_invalid' });
  assert.throws(() => command(owner, 'breakout-start', { rooms: [...roomDefinitions, roomDefinitions[0]], assignments: [] }), { code: 'breakout_invalid' });
  assert.throws(() => command(owner, 'breakout-start', { rooms: [...roomDefinitions, { frameId: 'stale', name: 'Zone perdu' }], assignments: [] }),
    { code: 'breakout_frame_unavailable' });
  const editors = Array.from({ length: 301 }, (_, index) => room.addUser(`editor-${index}`, 'editor'));
  const assignments = editors.map(client => ({ userId: client.session.user.id, frameId: frames[0] }));
  assert.throws(() => command(owner, 'breakout-start', { rooms: roomDefinitions, assignments }), { code: 'breakout_invalid' });
  command(owner, 'breakout-start', { rooms: roomDefinitions, assignments: assignments.slice(0, 300) });
  const { id } = latest(owner);
  const extra = editors.at(-1);
  assert.throws(() => command(extra, 'breakout-join', { id, frameId: frames[1] }), { code: 'breakout_full' });
  const toggling = editors[0];
  for (let step = 0; step < 12; step++) command(toggling, 'breakout-join', { id, frameId: frames[1 + step % 2] });
  assert.throws(() => command(toggling, 'breakout-join', { id, frameId: frames[0] }), { code: 'breakout_rate_limited' });
  command(toggling, 'breakout-leave', { id });
  const afterLeave = flushCount(room.state);
  command(toggling, 'breakout-leave', { id });
  assert.equal(flushCount(room.state), afterLeave);
  assert.equal(latest(toggling).frameId, null);
  command(extra, 'breakout-join', { id, frameId: frames[1] });
  assert.equal(latest(extra).frameId, frames[1]);
  command(owner, 'breakout-stop', { id });
  assert.equal(latest(extra), null);
});

test('one publication serves a burst of 120 independent joins and owner stop cancels the next update', () => {
  const { board, command, count, latest, publications } = deferredFixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  const editors = Array.from({ length: 120 }, (_, index) => room.addUser(`editor-${index}`, 'editor'));
  const reader = room.addUser('reader', 'viewer');
  const originalIterator = room.state.clients[Symbol.iterator].bind(room.state.clients);
  let roomTraversals = 0;
  room.state.clients[Symbol.iterator] = () => {
    roomTraversals++;
    return originalIterator();
  };
  command(owner, 'breakout-start', { rooms: roomDefinitions, assignments: [] });
  const { id } = latest(owner);
  assert.equal(roomTraversals, 1);
  assert.equal(count(owner), 1);
  assert.equal(new Set(editors.map(editor => editor.draftScope)).size, 120);

  for (const [index, editor] of editors.entries()) command(editor, 'breakout-join', { id, frameId: frames[index % frames.length] });
  assert.equal(roomTraversals, 1);
  assert.equal(count(owner), 1);
  assert.equal(publications.length, 1);
  assert.equal(publications[0].delay, 28);
  publications[0].publish();
  assert.equal(roomTraversals, 2);
  assert.equal(count(owner), 2);
  assert.equal(count(reader), 0);
  assert.equal(latest(owner).assignments.length, 120);
  for (const [index, editor] of editors.entries()) {
    assert.equal(count(editor), 2);
    assert.equal(latest(editor).frameId, frames[index % frames.length]);
    assert.deepEqual(latest(editor).rooms.map(room => room.count), [40, 40, 40]);
    assert.equal(Object.hasOwn(latest(editor), 'assignments'), false);
  }

  command(editors[0], 'breakout-join', { id, frameId: frames[1] });
  command(editors[1], 'breakout-leave', { id });
  assert.equal(publications.length, 2);
  command(owner, 'breakout-stop', { id });
  assert.equal(publications[1].canceled, true);
  assert.equal(latest(owner), null);
  assert.equal(latest(editors[0]), null);
  publications[1].publish();
  assert.equal(roomTraversals, 3);
  assert.equal(count(owner), 3);
  assert.equal(count(editors[0]), 3);
});

test('scope and frame invalidation publish immediately through any queued assignment update', () => {
  const { board, command, count, latest, publications } = deferredFixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  const first = room.addUser('first', 'editor');
  const second = room.addUser('second', 'editor');
  command(owner, 'breakout-start', { rooms: roomDefinitions, assignments: [] });
  const { id } = latest(owner);
  command(first, 'breakout-join', { id, frameId: frames[0] });
  command(second, 'breakout-join', { id, frameId: frames[1] });
  room.grant('first', 'viewer');
  assert.equal(publications[0].canceled, true);
  assert.equal(latest(first), null);
  assert.equal(latest(second).frameId, frames[1]);
  assert.deepEqual(latest(owner).assignments, [{ userId: 'second', frameId: frames[1] }]);
  publications[0].publish();
  assert.equal(count(owner), 2);

  command(second, 'breakout-join', { id, frameId: frames[2] });
  room.liveFrames.delete(frames[2]);
  room.commit({ kind: 'delete', objectId: frames[2] });
  assert.equal(publications[1].canceled, true);
  assert.equal(latest(second).frameId, null);
  assert.deepEqual(latest(owner).rooms.map(item => item.frameId), frames.slice(0, 2));
  publications[1].publish();
  assert.equal(count(owner), 3);
  assert.equal(count(first), 2);
});

test('breakout navigation setting is optional, strict and absent from unlocked projections', () => {
  const { board, command, count, flushCount, latest } = fixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  const editor = room.addUser('editor', 'editor');
  const settings = { rooms: roomDefinitions, assignments: [{ userId: 'editor', frameId: frames[0] }] };

  assert.throws(() => command(owner, 'breakout-start', { ...settings, lockNavigation: 'true' }), { code: 'breakout_invalid' });
  assert.equal(room.state.breakoutSession, undefined);
  assert.equal(flushCount(room.state), 0);
  assert.equal(count(owner) + count(editor), 0);

  command(owner, 'breakout-start', settings);
  const { id: firstId, ...firstOwner } = latest(owner);
  const { id: _firstEditorId, ...firstEditor } = latest(editor);
  assert.equal(Object.hasOwn(firstOwner, 'lockNavigation'), false);
  assert.equal(Object.hasOwn(firstEditor, 'lockNavigation'), false);
  assert.equal(firstEditor.frameId, frames[0]);
  command(owner, 'breakout-stop', { id: firstId });

  command(owner, 'breakout-start', { ...settings, lockNavigation: false });
  const { id: secondId, ...secondOwner } = latest(owner);
  const { id: _secondEditorId, ...secondEditor } = latest(editor);
  assert.notEqual(secondId, firstId);
  assert.deepEqual(secondOwner, firstOwner);
  assert.deepEqual(secondEditor, firstEditor);
});

test('locked breakout navigation follows the authorized session through reconnect, downgrade and stop', () => {
  const { board, command, count, latest } = fixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  const editor = room.addUser('editor', 'editor');
  const peer = room.addUser('peer', 'editor');
  const reader = room.addUser('reader', 'viewer');
  const outsider = board('other').addUser('editor', 'editor');
  command(owner, 'breakout-start', { rooms: roomDefinitions, lockNavigation: true,
    assignments: [{ userId: 'editor', frameId: frames[1] }] });
  const { id } = latest(owner);
  assert.equal(latest(owner).lockNavigation, true);
  assert.equal(latest(owner).canControl, true);
  assert.equal(latest(editor).lockNavigation, true);
  assert.equal(latest(editor).frameId, frames[1]);
  assert.equal(latest(peer).lockNavigation, true);
  assert.equal(latest(peer).frameId, null);
  for (const participant of [editor, peer]) {
    assert.equal(Object.hasOwn(latest(participant), 'assignments'), false);
    assert.equal(Object.hasOwn(latest(participant), 'canControl'), false);
  }
  assert.throws(() => command(editor, 'breakout-join', { id, frameId: frames[0], lockNavigation: false }), { code: 'breakout_invalid' });
  assert.equal(count(reader) + count(outsider), 0);

  room.detach(editor);
  const reconnected = room.addUser('editor', 'editor');
  assert.deepEqual(latest(reconnected), latest(editor));
  room.grant('editor', 'viewer');
  assert.equal(latest(reconnected), null);
  assert.deepEqual(latest(owner).assignments, []);
  command(owner, 'breakout-stop', { id });
  assert.equal(latest(owner), null);
  assert.equal(latest(peer), null);
  assert.equal(count(reconnected), 2);
  assert.equal(count(reader) + count(outsider), 0);
});

test('a new name of the host reaches everyone, and only theirs changes', () => {
  const { board, command, controller, latest, count } = fixture();
  const room = board('board');
  const owner = room.addUser('owner', 'owner');
  const editor = room.addUser('editor', 'editor');
  command(owner, 'breakout-start', { rooms: roomDefinitions, assignments: [] });
  const before = latest(editor);
  controller.renamed(room.state, 'editor', 'Autre nom');
  assert.equal(count(editor), 1);
  controller.renamed(room.state, 'owner', 'Nouveau nom');
  assert.deepEqual(latest(editor), { ...before, host: { id: 'owner', name: 'Nouveau nom' } });
  assert.equal(latest(owner).canControl, true);
});
