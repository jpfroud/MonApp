import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBoardCallRelayLifecycle } from '../../server/board-call-relay-lifecycle.mjs';

const relayA = Object.freeze({ id: 'relay-a' });
const relayB = Object.freeze({ id: 'relay-b' });
const first = { boardId: 'test-board', generation: 'generation-a', relayInstance: relayA };
const next = { ...first, generation: 'generation-b' };
const target = (handle, relayInstance = relayA) => ({ relayInstanceId: relayInstance.id, roomName: handle.roomName });
const afterPendingMicrotasks = () => new Promise(resolve => setImmediate(resolve));

test('a shorter deadline overrides the pending stop budget for the same incarnation', async () => {
  const longer = Promise.withResolvers();
  const calls = [];
  const lifecycle = createBoardCallRelayLifecycle({ createRoom: () => true, deleteRoom: () => 'deleted', inspectRoom: () => 'absent',
    verifyRelayStopped(args, deadline) {
      calls.push({ args, deadline });
      return calls.length === 1 ? longer.promise : true;
    },
  });
  const handle = lifecycle.open(first);
  await handle.ready;
  const stop = lifecycle.verifyStop(handle, 6_000);
  assert.equal(lifecycle.verifyStop(handle, 7_000), stop);
  const sooner = lifecycle.verifyStop(handle, 4_000);
  assert.notEqual(sooner, stop);
  assert.equal(await sooner, true);
  longer.resolve(false);
  await stop;
  assert.deepEqual(calls, [{ args: target(handle), deadline: 6_000 }, { args: target(handle), deadline: 4_000 }]);
  assert.equal(await lifecycle.verifyStop(handle, 8_000), true);
});

test('opening reserves the board before the RPC and cutoff waits for a late creation', async () => {
  const deferred = Promise.withResolvers();
  const calls = [];
  let observed;
  const lifecycle = createBoardCallRelayLifecycle({
    createRoom(args) {
      observed = lifecycle.open(first);
      calls.push(['create', args]);
      return deferred.promise;
    },
    deleteRoom(args) { calls.push(['delete', args]); return 'deleted'; },
    inspectRoom(args) { calls.push(['inspect', args]); return 'absent'; },
  });
  const handle = lifecycle.open(first);
  assert.ok(handle);
  assert.deepEqual(calls, []);
  assert.equal(lifecycle.open(first), handle);
  assert.equal(lifecycle.open({ ...first, relayInstance: relayB }), null);
  assert.equal(lifecycle.open(next), null);
  assert.equal(lifecycle.isOpen(handle), false);

  await Promise.resolve();
  assert.equal(observed, handle);
  assert.deepEqual(calls, [['create', { ...target(handle), maxParticipants: 25 }]]);
  const cut = lifecycle.cutoff(handle);
  assert.equal(lifecycle.cutoff(handle), cut);
  assert.equal(lifecycle.open(first), null);
  const early = [];
  cut.then(result => early.push(result));
  await afterPendingMicrotasks();
  assert.deepEqual(early, []);
  assert.equal(calls.length, 1);
  assert.equal(lifecycle.open(next), null);

  deferred.resolve(true);
  assert.deepEqual(await handle.ready, { status: 'withdrawing' });
  assert.equal(await cut, true);
  assert.equal(lifecycle.isOpen(handle), false);
  assert.deepEqual(calls.slice(1), [['delete', target(handle)], ['inspect', target(handle)]]);
  const following = lifecycle.open(next);
  assert.ok(following);
  assert.notEqual(following.roomName, handle.roomName);
  assert.deepEqual(await following.ready, { status: 'open', roomName: following.roomName });
  assert.equal(lifecycle.isOpen(following), true);
  assert.equal(await lifecycle.cutoff(handle), true);
  assert.equal(lifecycle.isOpen(following), true);
  assert.equal(calls.length, 4);
});

test('a not-found deletion needs a definitive absence check after creation', async () => {
  for (const presence of ['present', undefined, 'absent']) {
    const calls = [];
    const lifecycle = createBoardCallRelayLifecycle({
      createRoom() { calls.push('create'); return true; },
      deleteRoom() { calls.push('delete'); return 'not_found'; },
      inspectRoom() { calls.push('inspect'); return presence; },
    });
    const handle = lifecycle.open(first);
    const outcome = lifecycle.cutoff(handle);
    assert.deepEqual(await handle.ready, { status: 'withdrawing' });
    assert.equal(await outcome, presence === 'absent');
    assert.deepEqual(calls, ['create', 'delete', 'inspect']);
    assert.equal(Boolean(lifecycle.open(next)), presence === 'absent');
  }
});

test('an indeterminate creation cannot open or release its board even before anyone observes ready', async () => {
  const deferred = Promise.withResolvers();
  const checks = [];
  const lifecycle = createBoardCallRelayLifecycle({
    createRoom: () => deferred.promise,
    deleteRoom() { checks.push('delete'); return 'not_found'; },
    inspectRoom() { checks.push('inspect'); return 'absent'; },
  });
  const handle = lifecycle.open(first);
  const outcome = lifecycle.cutoff(handle);
  deferred.reject(new Error('Synthetic transport timeout'));
  assert.equal(await outcome, false);
  await afterPendingMicrotasks();
  assert.deepEqual(await handle.ready, { status: 'indeterminate' });
  assert.equal(lifecycle.isOpen(handle), false);
  assert.equal(lifecycle.open(next), null);
  assert.deepEqual(checks, []);
});

test('a rejected delete or inspection fences existing authorization and preserves independent boards', async () => {
  for (const failDelete of [false, true]) {
    const lifecycle = createBoardCallRelayLifecycle({
      createRoom: () => true,
      deleteRoom() {
        if (failDelete) throw new Error('Synthetic deletion failure');
        return 'deleted';
      },
      async inspectRoom() { throw new Error('Synthetic inspection failure'); },
    });
    const handle = lifecycle.open(first);
    assert.deepEqual(await handle.ready, { status: 'open', roomName: handle.roomName });
    assert.equal(await lifecycle.cutoff({ ...handle }), false);
    assert.equal(lifecycle.isOpen(handle), true);
    const outcome = lifecycle.cutoff(handle);
    assert.equal(lifecycle.isOpen(handle), false);
    assert.equal(await outcome, false);
    assert.equal(lifecycle.open(next), null);
    const independent = lifecycle.open({ ...first, boardId: 'different-board' });
    assert.equal((await independent.ready).status, 'open');
  }
});

test('a known room can be reconciled after uncertain deletion or inspection without duplicate RPCs', async () => {
  const calls = [];
  const firstDeletion = Promise.withResolvers();
  const lastInspection = Promise.withResolvers();
  const reachedInspection = Promise.withResolvers();
  let deletions = 0;
  let inspections = 0;
  const lifecycle = createBoardCallRelayLifecycle({
    createRoom: () => true,
    deleteRoom(args) {
      calls.push(['delete', args]);
      return ++deletions === 1 ? firstDeletion.promise : 'not_found';
    },
    inspectRoom(args) {
      calls.push(['inspect', args]);
      if (++inspections === 1) return 'present';
      reachedInspection.resolve();
      return lastInspection.promise;
    },
    verifyRelayStopped() { assert.fail('known rooms must use their exact control target'); },
  });
  const handle = lifecycle.open(first);
  await handle.ready;
  const failed = lifecycle.cutoff(handle);
  assert.equal(lifecycle.reconcile(handle), failed);
  firstDeletion.reject(new Error('Synthetic deletion timeout'));
  assert.equal(await failed, false);
  assert.equal(lifecycle.open(next), null);
  assert.equal(await lifecycle.reconcile(handle), false);

  const final = lifecycle.reconcile(handle);
  await reachedInspection.promise;
  assert.equal(lifecycle.cutoff(handle), final);
  assert.equal(lifecycle.reconcile(handle), final);
  assert.equal(lifecycle.open(next), null);
  lastInspection.resolve('absent');
  assert.equal(await final, true);
  assert.equal(await lifecycle.reconcile(handle), true);
  assert.ok(lifecycle.open(next));
  assert.deepEqual(calls, ['delete', 'delete', 'inspect', 'delete', 'inspect'].map(action => [action, target(handle)]));
});

test('an ambiguous create can only be released by verified stoppage of its exact relay incarnation', async () => {
  const confirmations = [undefined, 'not_found', new Error('Synthetic verifier timeout'), true];
  const observed = [];
  const unexpected = [];
  const lifecycle = createBoardCallRelayLifecycle({
    createRoom() { throw new Error('Synthetic creation timeout'); },
    deleteRoom() { unexpected.push('delete'); return 'not_found'; },
    inspectRoom() { unexpected.push('inspect'); return 'absent'; },
    verifyRelayStopped(args) {
      observed.push(args);
      const result = confirmations.shift();
      if (result instanceof Error) throw result;
      return result;
    },
  });
  const handle = lifecycle.open(first);
  assert.deepEqual(await handle.ready, { status: 'indeterminate' });
  assert.equal(await lifecycle.reconcile({ ...handle }), false);
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(await lifecycle.reconcile(handle), false);
    assert.equal(lifecycle.open(next), null);
  }
  assert.equal(await lifecycle.reconcile(handle), true);
  assert.equal(await lifecycle.cutoff(handle), true);
  assert.equal(lifecycle.open(next), null);
  assert.equal(observed.length, 4);
  assert.deepEqual(unexpected, []);
  for (const scope of observed) {
    assert.deepEqual(scope, target(handle));
    assert.ok(Object.isFrozen(scope));
    assert.equal(scope, observed[0]);
  }
});

test('a verified stop releases a hung create and its cutoff, even if the old RPC later succeeds', async () => {
  const previousCreate = Promise.withResolvers();
  const stop = Promise.withResolvers();
  const calls = [];
  const lifecycle = createBoardCallRelayLifecycle({
    createRoom(args) {
      calls.push(['create', args]);
      return args.relayInstanceId === relayA.id ? previousCreate.promise : true;
    },
    deleteRoom(args) { calls.push(['delete', args]); return 'deleted'; },
    inspectRoom(args) { calls.push(['inspect', args]); return 'absent'; },
    verifyRelayStopped(args) { calls.push(['verify', args]); return stop.promise; },
  });
  const handle = lifecycle.open(first);
  const cutoff = lifecycle.cutoff(handle);
  const reconciliation = lifecycle.reconcile(handle);
  assert.equal(lifecycle.reconcile(handle), reconciliation);
  assert.equal(lifecycle.cutoff(handle), cutoff);
  await afterPendingMicrotasks();
  const replacement = { ...next, relayInstance: relayB };
  assert.equal(lifecycle.open(replacement), null);
  assert.deepEqual(calls, [['create', { ...target(handle), maxParticipants: 25 }], ['verify', target(handle)]]);

  stop.resolve(true);
  assert.equal(await reconciliation, true);
  assert.equal(await cutoff, true);
  assert.deepEqual(await handle.ready, { status: 'withdrawing' });
  const following = lifecycle.open(replacement);
  assert.equal((await following.ready).status, 'open');
  previousCreate.resolve(true);
  await afterPendingMicrotasks();
  assert.equal(lifecycle.isOpen(handle), false);
  assert.equal(lifecycle.isOpen(following), true);
  assert.equal(await lifecycle.reconcile(handle), true);
  assert.deepEqual(calls.slice(2), [['create', { ...target(following, relayB), maxParticipants: 25 }]]);
});

test('a late deletion result cannot send an inspection after the old relay has been stopped', async () => {
  const firstStop = Promise.withResolvers();
  const secondStop = Promise.withResolvers();
  const deletion = Promise.withResolvers();
  const reachedDeletion = Promise.withResolvers();
  const calls = [];
  let stopChecks = 0;
  const lifecycle = createBoardCallRelayLifecycle({
    createRoom: () => true,
    deleteRoom(args) {
      calls.push(['delete', args]);
      reachedDeletion.resolve();
      return deletion.promise;
    },
    inspectRoom(args) { calls.push(['inspect', args]); return 'absent'; },
    verifyRelayStopped(args) {
      calls.push(['verify', args]);
      return ++stopChecks === 1 ? firstStop.promise : secondStop.promise;
    },
  });
  const handle = lifecycle.open(first);
  assert.equal((await handle.ready).status, 'open');
  const cutoff = lifecycle.cutoff(handle);
  await reachedDeletion.promise;
  assert.equal(lifecycle.reconcile(handle), cutoff);
  const initialCheck = lifecycle.verifyStop(handle);
  assert.equal(lifecycle.verifyStop(handle), initialCheck);
  firstStop.resolve(false);
  assert.equal(await initialCheck, false);
  assert.equal(lifecycle.open(next), null);
  const stopped = lifecycle.verifyStop(handle);
  assert.equal(lifecycle.cutoff(handle), cutoff);
  secondStop.resolve(true);

  assert.equal(await stopped, true);
  assert.equal(await cutoff, true);
  const following = lifecycle.open({ ...next, relayInstance: relayB });
  assert.equal((await following.ready).status, 'open');
  deletion.resolve('not_found');
  await afterPendingMicrotasks();
  assert.deepEqual(calls, [['delete', target(handle)], ['verify', target(handle)], ['verify', target(handle)]]);
  assert.equal(lifecycle.isOpen(following), true);
});

test('confirmation of a room deletion cannot stand in for proof that its relay stopped', async () => {
  const stop = Promise.withResolvers();
  const lifecycle = createBoardCallRelayLifecycle({
    createRoom: () => true,
    deleteRoom: () => 'deleted',
    inspectRoom: () => 'absent',
    verifyRelayStopped: () => stop.promise,
  });
  const handle = lifecycle.open(first);
  await handle.ready;
  const stopProof = lifecycle.verifyStop(handle);
  assert.equal(await lifecycle.cutoff(handle), true);
  const observed = [];
  stopProof.then(result => observed.push(result));
  await afterPendingMicrotasks();
  assert.deepEqual(observed, []);
  assert.ok(lifecycle.open(next));
  stop.resolve(false);
  assert.equal(await stopProof, false);
});

test('a verified stop fences other rooms on that incarnation and leaves another relay available', async () => {
  const hanging = Promise.withResolvers();
  const issued = [];
  const stopChecks = [];
  const stopped = Promise.withResolvers();
  const lifecycle = createBoardCallRelayLifecycle({
    createRoom(args) {
      issued.push(args);
      return issued.length === 1 ? hanging.promise : true;
    },
    deleteRoom() { assert.fail('control must not be sent to a stopped incarnation'); },
    inspectRoom() { assert.fail('control must not be sent to a stopped incarnation'); },
    verifyRelayStopped(scope) { stopChecks.push(scope); return stopped.promise; },
  });
  const handle = lifecycle.open(first);
  const sameRelayBoard = { ...first, boardId: 'same-relay-board' };
  const sameRelay = lifecycle.open(sameRelayBoard);
  const joinedCheckBoard = lifecycle.open({ ...first, boardId: 'another-waiting-board' });
  const otherRelay = lifecycle.open({ ...first, boardId: 'other-relay-board', relayInstance: relayB });
  assert.equal((await sameRelay.ready).status, 'open');
  assert.equal((await otherRelay.ready).status, 'open');
  const firstCheck = lifecycle.reconcile(handle);
  const joinedCheck = lifecycle.verifyStop(joinedCheckBoard);
  await afterPendingMicrotasks();
  assert.deepEqual(stopChecks, [target(handle)]);
  stopped.resolve(true);
  assert.deepEqual(await Promise.all([firstCheck, joinedCheck]), [true, true]);
  assert.equal(lifecycle.isOpen(sameRelay), false);
  assert.equal(lifecycle.isOpen(otherRelay), true);
  assert.equal(lifecycle.open(next), null);
  const createOnReplacement = { ...sameRelayBoard, generation: next.generation, relayInstance: relayB };
  assert.equal(lifecycle.open(createOnReplacement), null);
  assert.equal(await lifecycle.cutoff(sameRelay), true);
  const replacement = lifecycle.open(createOnReplacement);
  assert.equal((await replacement.ready).status, 'open');
  assert.equal(issued.length, 5);
});
