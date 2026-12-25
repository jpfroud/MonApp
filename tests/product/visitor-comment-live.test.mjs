import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { createLive } from '../../server/live.mjs';
import { createVisitorLive } from '../../server/visitor-live.mjs';
import { createVisitorCommentLive } from '../../server/visitor-comment-live.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';

const origin = 'https://boards.example.test';
const host = new URL(origin).host;
const watch = (anchor, watchId = randomUUID()) => ({ type: 'visitor-comments-watch', watchId, ...anchor });
const unwatch = ({ watchId }) => ({ type: 'visitor-comments-unwatch', watchId });

async function fixture(t) {
  const boardId = randomUUID();
  const linkId = randomUUID();
  const otherLink = randomUUID();
  const anchor = { objectId: 'published-note', createdRevision: -3 };
  const otherAnchor = { objectId: 'another-note', createdRevision: 7 };
  const expiresAt = Date.now() + 60_000;
  const visitors = Array.from({ length: 3 }, (_, index) => {
    const cookie = '__Host-canevif_visitor=c1.' + randomBytes(32).toString('base64url');
    return { cookie, linkId: index === 2 ? otherLink : linkId, scope: randomBytes(32).toString('hex'), allowed: true };
  });
  const sessions = new Map(visitors.map(actor => [visitorSessionHash({ headers: { cookie: actor.cookie } }), actor]));
  const member = { user: { id: randomUUID(), name: 'Membre synthétique' }, hash: randomUUID(), expiresAt };
  let memberProof = true;
  let memberSession = true;
  let generation = anchor.createdRevision;
  const auth = { readSession: request => request.headers.cookie === 'member=fixture' && memberSession ? member : null };
  const subscriptions = [];
  const validAnchor = candidate => (candidate.objectId === anchor.objectId && candidate.createdRevision === generation)
    || (candidate.objectId === otherAnchor.objectId && candidate.createdRevision === otherAnchor.createdRevision);
  const store = {
    organizationSsoActive: true,
    presentationSequences: {},
    liveAdmission: () => ({ snapshot: { board: { id: boardId, role: 'viewer' }, objects: [], revision: 0 } }),
    canFacilitate: () => false,
    readTogether: (_kind, _args, work) => work(),
    liveWorkshops: { read: () => ({}) },
    sessionInfo: hash => memberSession && hash === member.hash ? member : null,
    canWatchMemberVisitorComments(board, account, principal, candidate) {
      assert.equal(board, boardId);
      assert.equal(account, member.user.id);
      assert.deepEqual(principal, { kind: 'member', accountId: account, sessionHash: member.hash, accountPins: [account] });
      return memberProof && memberSession && validAnchor(candidate) ? { boardId, ...candidate } : null;
    },
  };
  const comments = createVisitorCommentLive();
  const visitorLive = createVisitorLive({ origin, allowsHost: request => request.headers.host === host, limit() {},
    readStates(clients) {
      return clients.map(({ sessionHash, linkId: pin }) => {
        const actor = sessions.get(sessionHash);
        return actor && (!pin || pin === actor.linkId)
          ? { boardId, revision: 0, writable: true, expiresAt, scope: actor.scope } : null;
      });
    },
    visitorComments: comments,
    canWatchComments(sessionHash, pin, scope, candidate) {
      const actor = sessions.get(sessionHash);
      subscriptions.push({ actor, candidate });
      return actor?.allowed && actor.linkId === pin && actor.scope === scope && validAnchor(candidate)
        ? { boardId, linkId: actor.linkId, ...candidate } : null;
    },
  });
  const memberLive = createLive(store, auth, { schedule: () => () => {} }, () => true, undefined, undefined,
    undefined, undefined, undefined, false, undefined, comments);
  const app = createServer();
  app.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, origin);
    const live = url.pathname === '/api/visitors/live' ? visitorLive : memberLive;
    live.upgrade(request, socket, head, url);
  });
  const sockets = new Set();
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => {
    comments.close();
    visitorLive.close();
    memberLive.close();
    for (const ws of sockets) ws.terminate();
    await new Promise(resolve => app.close(resolve));
  });

  async function connect(path, cookie) {
    const ws = new WebSocket(`ws://127.0.0.1:${app.address().port}${path}`, { origin, headers: { Host: host, Cookie: cookie } });
    sockets.add(ws);
    const frames = [];
    ws.on('message', raw => frames.push(JSON.parse(raw.toString())));
    await once(ws, 'open');
    const send = message => ws.send(JSON.stringify(message));
    async function next(type, watchId, from = 0) {
      const signal = AbortSignal.timeout(2_000);
      for (;;) {
        const matched = frames.slice(from).find(frame => frame.type === type && (!watchId || frame.watchId === watchId));
        if (matched) return matched;
        await once(ws, 'message', { signal });
      }
    }
    async function subscribe(message, type = 'visitor-comments-ready') {
      send(message);
      assert.deepEqual(await next(type, message.watchId), { type, watchId: message.watchId });
    }
    return { ws, frames, send, next, subscribe };
  }

  async function connectVisitor(actor) {
    const peer = await connect('/api/visitors/live', actor.cookie);
    peer.send({ type: 'join', linkId: actor.linkId });
    assert.equal((await peer.next('ready')).scope, actor.scope);
    return peer;
  }

  async function connectMember(pinned = true) {
    const peer = await connect(`/api/boards/${boardId}/live${pinned ? `?account=${member.user.id}` : ''}`, 'member=fixture');
    await peer.next('snapshot');
    return peer;
  }

  return { visitors, connectVisitor, connectMember, anchor, otherAnchor, subscriptions,
    publish: (subject = anchor, link = linkId) => comments.publish({ boardId, linkId: link, ...subject }),
    grant: () => { memberProof = true; }, withdrawProof: () => { memberProof = false; }, expireMember: () => { memberSession = false; },
    replaceAnchor: () => { generation++; return { ...anchor, createdRevision: generation }; } };
}

const change = 'visitor-comments-changed';
const unavailable = 'visitor-comments-unavailable';

test('comment notices coalesce and reach only subscribers authorized for the exact link and incarnation', async t => {
  const f = await fixture(t);
  const [first, second, unrelated, member, unpinned] = await Promise.all([
    ...f.visitors.map(f.connectVisitor), f.connectMember(), f.connectMember(false),
  ]);
  const firstWatch = watch(f.anchor);
  const secondWatch = watch(f.otherAnchor);
  const unrelatedWatch = watch(f.anchor);
  const memberWatch = watch(f.anchor);
  await Promise.all([
    first.subscribe(firstWatch), second.subscribe(secondWatch), unrelated.subscribe(unrelatedWatch), member.subscribe(memberWatch),
    unpinned.subscribe(watch(f.anchor), unavailable),
  ]);

  f.publish();
  f.publish();
  assert.deepEqual(await first.next(change, firstWatch.watchId), { type: change, watchId: firstWatch.watchId });
  assert.deepEqual(await member.next(change, memberWatch.watchId), { type: change, watchId: memberWatch.watchId });
  await Promise.all([second.subscribe(watch(f.otherAnchor)), unrelated.subscribe(watch(f.anchor))]);
  for (const peer of [second, unrelated, unpinned]) assert.equal(peer.frames.some(frame => frame.type === change), false);
  assert.equal(first.frames.filter(frame => frame.type === change).length, 1);
  assert.equal(member.frames.filter(frame => frame.type === change).length, 1);
  assert.equal(f.subscriptions.filter(({ actor }) => actor === f.visitors[0]).length, 2);

  const replacementWatch = watch(f.otherAnchor);
  await first.subscribe(replacementWatch);
  const observerFrom = member.frames.length;
  f.publish();
  await member.next(change, memberWatch.watchId, observerFrom);
  assert.equal(first.frames.filter(frame => frame.type === change).length, 1);

  first.send(unwatch(firstWatch));
  const firstFrom = first.frames.length;
  f.publish(f.otherAnchor);
  await first.next(change, replacementWatch.watchId, firstFrom);
  first.send(unwatch(replacementWatch));
  const witness = watch(f.otherAnchor);
  await second.subscribe(witness);
  const firstAfterUnwatch = first.frames.length;
  f.publish(f.otherAnchor);
  await second.next(change, witness.watchId);
  await first.subscribe(watch(f.otherAnchor));
  assert.equal(first.frames.slice(firstAfterUnwatch).some(frame => frame.type === change), false);
});

test('comment dispatch rechecks visitor permission, member proof, session and incarnation after publication', async t => {
  const f = await fixture(t);
  const [first, witness, member] = await Promise.all([f.connectVisitor(f.visitors[0]), f.connectVisitor(f.visitors[1]), f.connectMember()]);
  const firstRevokedWatch = watch(f.anchor);
  const memberRevokedWatch = watch(f.anchor);
  await Promise.all([first.subscribe(firstRevokedWatch), witness.subscribe(watch(f.anchor)), member.subscribe(memberRevokedWatch)]);
  f.publish();
  f.visitors[0].allowed = false;
  f.withdrawProof();
  await witness.next(change);
  assert.equal(f.subscriptions.filter(({ actor }) => actor === f.visitors[0]).length, 2);
  await Promise.all([first.subscribe(watch(f.anchor), unavailable), member.subscribe(watch(f.anchor), unavailable)]);
  for (const [peer, subscription] of [[first, firstRevokedWatch], [member, memberRevokedWatch]]) {
    assert.deepEqual(peer.frames.filter(frame => frame.watchId === subscription.watchId),
      [{ type: 'visitor-comments-ready', watchId: subscription.watchId }]);
  }

  f.grant();
  const memberWatch = watch(f.anchor);
  const witnessFrom = witness.frames.length;
  await member.subscribe(memberWatch);
  f.publish();
  f.expireMember();
  await witness.next(change, undefined, witnessFrom);
  await member.subscribe(watch(f.anchor), unavailable);
  assert.equal(member.frames.some(frame => frame.type === change), false);

  f.publish();
  const replacement = f.replaceAnchor();
  const newWatch = watch(replacement);
  f.visitors[0].allowed = true;
  await first.subscribe(newWatch);
  f.publish(replacement);
  await first.next(change, newWatch.watchId);
  await witness.subscribe(watch(f.anchor), unavailable);
  assert.equal(witness.frames.slice(witnessFrom).filter(frame => frame.type === change).length, 1);

  const witnessWatch = watch(replacement);
  await witness.subscribe(witnessWatch);
  f.publish(replacement);
  await witness.next(change, witnessWatch.watchId);
});
