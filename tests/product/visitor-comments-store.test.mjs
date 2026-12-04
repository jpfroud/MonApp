import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { backupMonApp } from '../../scripts/backup.mjs';
import { createStore } from '../../server/store.mjs';
import { createVisitorComments, visitorCommentSchema } from '../../server/visitor-comments.mjs';
import { visitorLinkIssue, visitorSessionHash } from '../../server/visitor-links.mjs';
import { temporaryDatabase } from './support.mjs';

const hour = 60 * 60 * 1000;
const note = () => ({ id: randomUUID(), type: 'sticky', text: 'Post-it de recette', x: 0, y: 0, w: 140, h: 110 });
const options = { visitorLinksEnabled: true, visitorContributionEnabled: true };

function open(path) {
  return createStore(path, undefined, undefined, undefined, options);
}

async function fixture(t) {
  const database = await temporaryDatabase();
  let store = open(database.path);
  t.after(async () => { store.close(); await database.close(); });
  const owner = store.createUser('Membre de recette', 'owner@example.test', 'fixture-unused');
  const stranger = store.createUser('Autre membre', 'stranger@example.test', 'fixture-unused');
  const sessionHash = 'fixture-session-' + randomUUID();
  store.replaceSession(null, sessionHash, owner.id, Date.now(), Date.now() + hour);
  const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
  const strangerHash = 'fixture-session-' + randomUUID();
  store.replaceSession(null, strangerHash, stranger.id, Date.now(), Date.now() + hour);
  const strangerPrincipal = { kind: 'member', accountId: stranger.id, sessionHash: strangerHash, accountPins: [stranger.id] };
  const first = note();
  const other = note();
  const board = store.importBoard(owner.id, 'Commentaires de recette', [first, other]);
  const { draftScope } = store.snapshot(board.id, owner.id);
  function issue(noteComments, role = 'contribute') {
    return store.visitorLinks.create(board.id, owner.id, hour, null, role, { noteComments });
  }
  function admit(link) {
    const { token } = store.visitorLinks.redeem(link.token, null);
    const sessionHash = visitorSessionHash({ headers: { cookie: '__Host-monapp_visitor=' + token } });
    const [state] = store.visitorLinks.liveStates([{ sessionHash, linkId: link.link.id }]);
    const scope = state?.scope;
    return [sessionHash, link.link.id, scope];
  }
  const visitorSnapshot = session => store.visitorLinks.snapshot(session[0], null, session[1]);
  const target = (session, objectId = first.id) => ({
    objectId, createdRevision: visitorSnapshot(session).contribution.notes.find(note => note.id === objectId).createdRevision,
  });
  const send = (target, text = 'Un commentaire de recette') => ({
    id: randomUUID(), objectId: target.objectId, expectedCreatedRevision: target.createdRevision, text,
  });
  const current = (anchor = { objectId: first.id }) => store.readMemberVisitorComments(board.id, owner.id, principal, anchor);
  function memberWrite(operation) {
    return store.applyOperation(board.id, owner.id, { id: randomUUID(), ...operation }, draftScope);
  }
  function restart() { store.close(); store = open(database.path); }
  return { database, get store() { return store; }, owner, stranger, board, principal, strangerPrincipal, first, other,
    issue, admit, visitorSnapshot, target, send, current, memberWrite, restart };
}

test('visitor note comments require explicit grant and scope, and atomically replay a normalized receipt', async t => {
  const f = await fixture(t);
  for (const payload of [{ role: 'read', noteComments: true }, { role: 'contribute', noteComments: 'true' }]) {
    assert.throws(() => visitorLinkIssue({ durationHours: 1, ...payload }), { code: 'invalid_request' });
  }
  assert.equal(visitorLinkIssue({ durationHours: 1, role: 'contribute', noteComments: true }).noteComments, true);
  const disabled = f.issue(false);
  const unauthorized = f.admit(disabled);
  assert.equal(f.visitorSnapshot(unauthorized).contribution.noteComments, undefined);
  assert.throws(() => f.store.visitorLinks.readComments(...unauthorized, { objectId: f.first.id, createdRevision: -2 }), { status: 403 });
  assert.equal(f.store.visitorLinks.revoke(f.board.id, f.owner.id, disabled.link.id), true);

  const grant = f.issue(true);
  const first = f.admit(grant);
  const second = f.admit(grant);
  const anchor = f.target(first);
  assert.ok(anchor.createdRevision < 0);
  assert.equal(grant.link.noteComments, true);
  assert.equal(f.store.visitorLinks.current(f.board.id, f.owner.id).noteComments, true);
  assert.equal(f.visitorSnapshot(first).contribution.noteComments, true);
  assert.equal(f.store.visitorLinks.canWatchComments(...first, anchor)?.linkId, grant.link.id);
  assert.equal(f.store.visitorLinks.canWatchComments(first[0], first[1], second[2], anchor), null);
  assert.throws(() => f.store.visitorLinks.readComments(first[0], first[1], second[2], anchor), { status: 401 });

  f.store.createComment(f.board.id, f.owner.id, { objectId: f.first.id, parentId: null, text: 'Interne de recette' });
  const initialVersion = f.visitorSnapshot(first).version;
  const request = f.send(anchor, '  Contenu synthétique  ');
  const written = f.store.visitorLinks.writeComment(...first, request);
  assert.deepEqual(written.topic, { boardId: f.board.id, linkId: grant.link.id, ...anchor });
  assert.deepEqual(Object.keys(written.comment).sort(), ['authorName', 'createdAt', 'createdRevision', 'id', 'objectId', 'text']);
  assert.equal(written.comment.text, 'Contenu synthétique');
  assert.equal(written.comment.createdRevision, anchor.createdRevision);
  assert.deepEqual(f.store.visitorLinks.writeComment(...first, { ...request, text: request.text.trim() }),
    { comment: written.comment, duplicate: true });
  assert.throws(() => f.store.visitorLinks.writeComment(...first, { ...request, text: 'Autre texte' }), { status: 409 });
  assert.equal(f.visitorSnapshot(first).version, initialVersion);
  assert.deepEqual(f.store.visitorLinks.readComments(...second, anchor), { createdRevision: anchor.createdRevision,
    comments: [written.comment], nextCursor: null });
  assert.deepEqual(f.current().comments, [written.comment]);
  assert.equal(f.store.canWatchMemberVisitorComments(f.board.id, f.owner.id, f.principal, anchor)?.createdRevision,
    anchor.createdRevision);
  assert.equal(f.store.canWatchMemberVisitorComments(f.board.id, f.stranger.id, f.principal, anchor), null);
  assert.throws(() => f.store.readMemberVisitorComments(f.board.id, f.stranger.id, f.strangerPrincipal, anchor), { status: 404 });

  f.memberWrite({ kind: 'update', objectId: f.first.id, patch: { locked: true } });
  assert.throws(() => f.store.visitorLinks.writeComment(...first, request), { code: 'object_locked' });
  assert.equal(f.store.visitorLinks.canWatchComments(...first, anchor), null);
  assert.deepEqual(f.current().comments, [written.comment]);
  f.memberWrite({ kind: 'update', objectId: f.first.id, patch: { locked: false } });

  f.memberWrite({ kind: 'update', objectId: f.first.id, patch: { x: 70, text: 'Déplacé et modifié' } });
  f.restart();
  assert.deepEqual(f.store.visitorLinks.writeComment(...first, request), { comment: written.comment, duplicate: true });
  assert.deepEqual(f.current().comments, [written.comment]);
  assert.equal(f.store.visitorLinks.revoke(f.board.id, f.owner.id, grant.link.id), true);
  assert.throws(() => f.store.visitorLinks.writeComment(...first, request), { status: 401 });
  const replacement = f.admit(f.issue(true));
  assert.deepEqual(f.store.visitorLinks.readComments(...replacement, anchor).comments, []);
  assert.deepEqual(f.current().comments, [written.comment]);
});

test('visitor comments are anchored to the exact incarnation and survive archive, restore and backup', async t => {
  const f = await fixture(t);
  const visitor = f.admit(f.issue(true));
  const anchor = f.target(visitor);
  const request = f.send(anchor);
  const saved = f.store.visitorLinks.writeComment(...visitor, request).comment;
  const second = f.target(visitor, f.other.id);
  f.store.visitorLinks.writeComment(...visitor, f.send(second));
  const readRestored = await temporaryDatabase();
  t.after(() => readRestored.close());
  await backupMonApp(f.database.path, readRestored.path);
  const restored = open(readRestored.path);
  try {
    assert.deepEqual(restored.visitorLinks.writeComment(...visitor, request), { comment: saved, duplicate: true });
    assert.deepEqual(restored.readMemberVisitorComments(f.board.id, f.owner.id, f.principal, anchor).comments, [saved]);
  } finally { restored.close(); }

  f.memberWrite({ kind: 'delete', objectId: f.other.id });
  f.memberWrite({ kind: 'create', object: f.other });
  const replacement = f.target(visitor, f.other.id);
  assert.notEqual(replacement.createdRevision, second.createdRevision);
  assert.throws(() => f.store.visitorLinks.readComments(...visitor, second), { status: 409 });
  assert.deepEqual(f.store.visitorLinks.readComments(...visitor, replacement).comments, []);

  f.store.archiveBoard(f.board.id, f.owner.id, f.principal);
  assert.equal(f.store.visitorLinks.canWatchComments(...visitor, anchor), null);
  assert.throws(() => f.current(), { status: 404 });
  f.store.restoreArchivedBoard(f.board.id, f.owner.id, f.principal);
  assert.deepEqual(f.current().comments, [saved]);
  assert.throws(() => f.store.visitorLinks.writeComment(...visitor, request), { status: 401 });

  const raw = new DatabaseSync(f.database.path, { enableForeignKeyConstraints: true });
  try {
    for (const table of ['board_visitor_comments', 'board_visitor_comment_receipts']) {
      assert.equal(raw.prepare('SELECT count(*) AS total FROM ' + table + ' WHERE board_id = ?').get(f.board.id).total, 2);
    }
    assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { raw.close(); }
});

test('visitor comment reads, writes and receipts recheck the current board, target, workshop and expiry', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = await fixture(t);
  const link = f.store.visitorLinks.create(f.board.id, f.owner.id, 60_000, null, 'contribute', { noteComments: true });
  const visitor = f.admit(link);
  const anchor = f.target(visitor);
  const posted = f.send(anchor, 'Commentaire conservé après suspension');
  const saved = f.store.visitorLinks.writeComment(...visitor, posted).comment;

  function deny(target, matcher, replay) {
    assert.throws(() => f.store.visitorLinks.readComments(...visitor, target), matcher);
    assert.throws(() => f.store.visitorLinks.writeComment(...visitor, f.send(target)), matcher);
    if (replay) assert.throws(() => f.store.visitorLinks.writeComment(...visitor, replay), matcher);
    assert.equal(f.store.visitorLinks.canWatchComments(...visitor, target), null);
  }

  const external = note();
  const otherBoard = f.store.importBoard(f.owner.id, 'Autre tableau de recette', [external]);
  // Another published sticky has the same generation as an eligible object on this visit's board.
  deny({ objectId: external.id, createdRevision: -1 }, { status: 404 });
  const copyId = randomUUID();
  const linked = f.store.syncedCopies.create(f.board.id, f.owner.id, { id: copyId, sourceBoardId: otherBoard.id,
    sourceObjectId: external.id, draftScope: f.store.snapshot(f.board.id, f.owner.id).draftScope, x: 220, y: 120 }, f.principal);
  assert.equal(linked.copyId, copyId);
  deny({ objectId: copyId, createdRevision: linked.revision }, { status: 404 });

  const groupId = randomUUID();
  f.memberWrite({ kind: 'update', objectId: f.first.id, patch: { groupId } });
  deny(anchor, { code: 'visitor_note_grouped' }, posted);
  f.memberWrite({ kind: 'update', objectId: f.first.id, patch: { groupId: null } });
  assert.deepEqual(f.store.visitorLinks.readComments(...visitor, anchor).comments, [saved]);

  const start = f.store.privateWorkshop.change(f.board.id, f.owner.id,
    { action: 'start', anonymous: true, allowOthersToClose: false, allowSelfReveal: false }, f.principal);
  assert.ok(start.state.round.id);
  deny(anchor, { code: 'visitor_private_workshop' }, posted);
  f.store.privateWorkshop.change(f.board.id, f.owner.id, { action: 'close', roundId: start.state.round.id }, f.principal);
  assert.deepEqual(f.store.visitorLinks.writeComment(...visitor, posted), { comment: saved, duplicate: true });

  now += 60_000;
  deny(anchor, { status: 401 }, posted);
  assert.deepEqual(f.current(anchor).comments, [saved]);
});

test('the storage schema cascades on permanent board removal but not on link removal', () => {
  const raw = new DatabaseSync(':memory:', { enableForeignKeyConstraints: true });
  try {
    // Product boards have unrelated deletion dependencies. Exercise the comment FKs in isolation.
    raw.exec(`CREATE TABLE boards (id TEXT PRIMARY KEY) STRICT;
      CREATE TABLE board_visitor_contribution_links (link_id TEXT PRIMARY KEY) STRICT;
      INSERT INTO boards VALUES ('board');
      INSERT INTO board_visitor_contribution_links VALUES ('link');
      ${visitorCommentSchema}`);
    const repository = createVisitorComments(raw);
    repository.permit('link');
    repository.write({ boardId: 'board', linkId: 'link', objectId: 'note', createdRevision: -1 }, 'fixture-author',
      { id: randomUUID(), text: 'Commentaire de recette' }, Date.now());
    raw.exec("DELETE FROM board_visitor_contribution_links WHERE link_id = 'link'");
    assert.equal(repository.permitted('link'), false);
    for (const table of ['board_visitor_comments', 'board_visitor_comment_receipts']) {
      assert.equal(raw.prepare('SELECT count(*) AS total FROM ' + table).get().total, 1);
    }
    assert.equal(raw.prepare("DELETE FROM boards WHERE id = 'board'").run().changes, 1);
    for (const table of ['board_visitor_comments', 'board_visitor_comment_receipts']) {
      assert.equal(raw.prepare('SELECT count(*) AS total FROM ' + table).get().total, 0);
    }
    assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { raw.close(); }
});

test('comment pages keep insertion order through clock ties and rollback, with bounded, scoped cursors', async t => {
  const f = await fixture(t);
  const grant = f.issue(true);
  const visitor = f.admit(grant);
  const secondSession = f.admit(grant);
  const anchor = f.target(visitor);
  const otherAnchor = f.target(visitor, f.other.id);
  const maximumText = String.fromCharCode(1).repeat(3997);
  const publishedIds = [];
  function publish(index) {
    const text = 'x' + maximumText + String(index).padStart(2, '0');
    const { comment } = f.store.visitorLinks.writeComment(...visitor, f.send(anchor, text));
    publishedIds.push(comment.id);
    return comment.id;
  }
  for (let index = 0; index < 20; index++) publish(index);
  assert.equal(f.store.visitorLinks.readComments(...visitor, anchor).comments.length, 20);
  assert.equal(f.store.visitorLinks.readComments(...visitor, anchor).nextCursor, null);
  assert.throws(() => f.store.visitorLinks.writeComment(...visitor, f.send(anchor, 'é'.repeat(4001))), { status: 400 });
  assert.throws(() => f.store.visitorLinks.writeComment(...visitor, f.send(anchor, String.fromCharCode(0xd800))), { status: 400 });
  for (let index = 20; index < 35; index++) publish(index);
  const raw = new DatabaseSync(f.database.path);
  try { raw.prepare('UPDATE board_visitor_comments SET created_at = ?').run(1_730_000_000_000); }
  finally { raw.close(); }

  const firstPage = f.store.visitorLinks.readComments(...visitor, anchor);
  assert.ok(firstPage.nextCursor && firstPage.comments.length === 20);
  assert.deepEqual(firstPage.comments.map(comment => comment.id), publishedIds.slice(-20).reverse());
  assert.ok(firstPage.comments.every(comment => comment.text.length === 4000));
  const cursor = firstPage.nextCursor;
  assert.equal(cursor.includes(grant.link.id), false);
  assert.equal(cursor.includes(visitor[0]), false);
  assert.throws(() => f.store.visitorLinks.readComments(...visitor, { ...otherAnchor, cursor }), { status: 400 });
  assert.throws(() => f.store.visitorLinks.readComments(...secondSession, { ...anchor, cursor }), { status: 400 });
  assert.throws(() => f.current({ ...anchor, cursor }), { status: 400 });
  const memberPage = f.current(anchor);
  assert.throws(() => f.current({ objectId: anchor.objectId, cursor: memberPage.nextCursor }), { status: 400 });
  assert.throws(() => f.store.visitorLinks.readComments(...visitor, { ...anchor, cursor: memberPage.nextCursor }), { status: 400 });
  assert.throws(() => f.store.visitorLinks.readComments(...visitor, { ...anchor, cursor: cursor.slice(0, -1) + '!' }), { status: 400 });

  const ids = [];
  let page = firstPage;
  do {
    assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 512 * 1024);
    ids.push(...page.comments.map(item => item.id));
    if (!page.nextCursor) break;
    page = f.store.visitorLinks.readComments(...visitor, { ...anchor, cursor: page.nextCursor });
  } while (true);
  assert.equal(new Set(ids).size, 35);
  assert.deepEqual(ids, [...publishedIds].reverse());

  const newest = publish(35);
  const backwardsClock = new DatabaseSync(f.database.path);
  try { backwardsClock.prepare('UPDATE board_visitor_comments SET created_at = ? WHERE id = ?').run(1_729_999_999_000, newest); }
  finally { backwardsClock.close(); }
  assert.equal(f.store.visitorLinks.readComments(...visitor, anchor).comments[0].id, newest);
  assert.equal(f.current(anchor).comments[0].id, newest);
  assert.deepEqual(f.store.visitorLinks.readComments(...visitor, { ...anchor, cursor }).comments.map(comment => comment.id),
    ids.slice(20));
});

test('undo creation is blocked by a visitor comment from the same incarnation', async t => {
  const f = await fixture(t);
  const visitor = f.admit(f.issue(true));
  const [sessionHash, linkId, scope] = visitor;
  const object = note();
  const create = { id: randomUUID(), kind: 'create', object };
  const created = f.store.visitorLinks.writeNote(sessionHash, linkId, create, scope).receipt;
  const anchor = { objectId: object.id, createdRevision: created.createdRevision };
  const request = f.send(anchor);
  f.store.visitorLinks.writeComment(...visitor, request);
  const undo = { id: randomUUID(), kind: 'undo', targetOperationId: create.id };
  assert.throws(() => f.store.visitorLinks.writeNote(sessionHash, linkId, undo, scope), { code: 'visitor_history_conflict' });
  f.memberWrite({ kind: 'delete', objectId: object.id });
  const recreated = f.store.visitorLinks.writeNote(sessionHash, linkId, { ...create, id: randomUUID(), object: note() }, scope).receipt;
  const freshUndo = { ...undo, id: randomUUID(), targetOperationId: recreated.operationId };
  assert.equal(f.store.visitorLinks.writeNote(sessionHash, linkId, freshUndo, scope).receipt.revision, recreated.revision + 1);
});
