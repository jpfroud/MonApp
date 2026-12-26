import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { blankBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';
import { request } from './support.mjs';
import { boardObject, boardWithRoles, creation } from '../support/board-roles.mjs';

const leave = (f, person, headers) => f.call(person, '/membership', 'DELETE', undefined, headers);
const library = async (f, person) => (await request(f.url, '/api/boards', { cookie: person.cookie })).data;
const boards = async (f, person) => (await library(f, person)).boards.map(({ id }) => id);

test('each member leaves alone, the owner stays, and a stranger learns nothing', async t => {
  const f = await boardWithRoles(t);
  const watcher = await f.open(f.owner);
  const { reason, ...state } = (await f.call(f.owner, '/membership')).data;
  assert.deepEqual(state, { role: 'owner', canLeave: false });
  assert.match(reason, /Transmettez-le ou archivez-le/, 'la page dit quoi faire à la place');
  assert.equal((await library(f, f.viewer)).boardDeparture, true, 'l’accueil sait que ce serveur accepte un départ');
  const refused = await leave(f, f.owner);
  assert.equal(refused.status, 409);
  assert.equal(refused.data.code, 'board_owner_departure');
  for (const person of [f.former, f.outsider]) {
    assert.equal((await leave(f, person)).status, 404);
    assert.equal((await f.call(person, '/membership')).status, 404);
  }
  assert.equal((await f.call(null, '/membership', 'DELETE')).status, 401);
  // La page porte le compte pour lequel elle a demandé confirmation.
  assert.equal((await leave(f, f.editor, { 'X-Canevif-Account': f.viewer.id })).data.code, 'membership_account_changed');
  assert.equal((await request(f.url, `${f.path}/membership`, { cookie: f.editor.cookie, method: 'DELETE' })).data.code, 'membership_account_changed');

  for (const [person, role] of [[f.viewer, 'viewer'], [f.commenter, 'commenter'], [f.editor, 'editor']]) {
    assert.deepEqual((await f.call(person, '/membership')).data, { role, canLeave: true });
    const live = await f.open(person);
    const closed = new Promise(resolve => live.socket.once('close', resolve));
    assert.equal((await leave(f, person)).status, 200);
    await closed;
    assert.equal((await f.call(person)).status, 404, 'le tableau ne s’ouvre plus');
    assert.equal((await boards(f, person)).includes(f.boardId), false);
    assert.equal((await leave(f, person)).status, 404, 'on ne part qu’une fois');
    await watcher.next(frame => frame.type === 'members' && !frame.members.some(({ userId }) => userId === person.id));
  }
  assert.ok((await boards(f, f.owner)).includes(f.boardId));
  // Revenir demande une nouvelle invitation.
  await f.share(f.editor, 'viewer');
  assert.equal((await f.call(f.editor)).data.board.role, 'viewer');
});

test('leaving keeps the shared work and clears the personal data', async t => {
  const f = await boardWithRoles(t);
  await f.designate(f.editor);
  const live = await f.open(f.editor);
  const scope = f.scopeOf(f.editor);
  const created = ({ id }) => f.db.prepare('SELECT created_revision AS revision FROM board_objects WHERE board_id = ? AND id = ?').get(f.boardId, id).revision;
  const [note, zone, paper, card] = [boardObject('sticky', { text: 'Idée de Luc' }), boardObject('frame', { text: 'Zone' }),
    boardObject('document', { text: encodeBoardDocument(blankBoardDocument()) }), boardObject('card', { text: 'Tâche confiée' })];
  for (const object of [note, zone, paper, card]) assert.equal((await live.write(creation(object))).type, 'op');
  const comment = await f.call(f.editor, '/comments', 'POST', { text: 'Remarque de Luc' });
  assert.equal(comment.status, 201, comment.data?.code);
  const proposal = await f.call(f.editor, `/document-suggestions/${paper.id}`, 'POST', { action: 'propose', id: randomUUID(), draftScope: scope,
    generation: created(paper), target: { kind: 'title' }, expectedText: blankBoardDocument().title, text: 'Titre proposé par Luc' });
  assert.equal(proposal.status, 201, proposal.data?.code);
  const vote = { action: 'start', id: randomUUID(), name: 'Priorités', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null };
  assert.equal((await f.call(f.owner, '/voting', 'POST', vote)).status, 200);
  assert.equal((await f.call(f.editor, '/voting', 'POST', { action: 'vote', id: vote.id, expectedVersion: 0, votes: [note.id] })).status, 200);
  assert.equal((await f.call(f.owner, '/voting', 'POST', { action: 'close', id: vote.id })).status, 200);

  assert.equal((await f.call(f.editor, '/favorite', 'PUT')).status, 200);
  assert.equal((await f.call(f.editor, `/comment-follows/${comment.data.comment.id}`, 'PUT')).status, 200);
  assert.equal((await f.call(f.owner, '/comments', 'POST', { text: 'Réponse de Nour', parentId: comment.data.comment.id })).status, 201);
  const written = await f.call(f.editor, `/presenter-notes/${zone.id}`, 'PUT', { text: 'À dire à voix haute', expectedVersion: null, frameRevision: created(zone) });
  assert.equal(written.status, 200, written.data?.code);
  f.db.prepare('INSERT INTO board_card_assignees (board_id, object_id, assignee_id) VALUES (?, ?, ?)').run(f.boardId, card.id, f.editor.id);
  const round = await f.call(f.owner, '/private-workshop', 'POST', { action: 'start', anonymous: false, allowOthersToClose: false, allowSelfReveal: false });
  assert.equal(round.status, 200, round.data?.code);
  const secret = { action: 'save-note', roundId: round.data.round.id, noteId: randomUUID(), text: 'Jamais révélé', x: 0, y: 0 };
  assert.equal((await f.call(f.editor, '/private-workshop', 'POST', secret)).status, 200);

  // Table des données propres à la personne sur ce tableau, avec la colonne qui la nomme.
  const personal = Object.entries({ board_members: 'user_id', board_draft_scopes: 'user_id', board_favorites: 'user_id', board_presenter_notes: 'user_id',
    comment_follows: 'user_id', notifications: 'recipient_id', board_document_suggestions: 'author_id' });
  const owned = ([table, column]) => f.db.prepare(`SELECT count(*) AS total FROM ${table} WHERE ${column} = ?`).get(f.editor.id).total;
  const assigned = () => f.db.prepare('SELECT count(*) AS total FROM board_card_assignees WHERE assignee_id = ?').get(f.editor.id).total;
  const secrets = () => f.db.prepare('SELECT count(*) AS total FROM private_workshop_notes WHERE user_id = ? AND text IS NOT NULL').get(f.editor.id).total;
  for (const table of personal) assert.ok(owned(table) > 0, `${table[0]} rempli avant le départ`);
  assert.deepEqual([assigned(), secrets()], [1, 1]);

  assert.equal((await leave(f, f.editor)).status, 200);
  for (const table of personal) assert.equal(owned(table), 0, `${table[0]} vidé`);
  assert.deepEqual([assigned(), secrets()], [0, 0]);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_draft_scopes WHERE draft_scope = ?').get(scope).total, 0);

  const { data: kept } = await f.call(f.owner);
  assert.deepEqual(kept.objects.map(({ id }) => id).sort(), [note, zone, paper, card].map(({ id }) => id).sort());
  assert.deepEqual(kept.comments.map(({ text, authorName }) => [text, authorName]), [['Remarque de Luc', 'Luc'], ['Réponse de Nour', 'Nour']]);
  const ballots = (await f.call(f.owner, `/voting/${vote.id}`)).data;
  assert.ok(JSON.stringify(ballots).includes(note.id), `son vote compte toujours : ${JSON.stringify(ballots).slice(0, 700)}`);
  assert.equal((await f.call(f.owner, '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.equal((await f.objects()).some(({ text }) => text === 'Jamais révélé'), false, 'une note jamais révélée part avec son auteur');

  // Une écriture restée en file ne passe plus, même après une nouvelle invitation.
  await f.share(f.editor, 'editor');
  const back = await f.open(f.editor);
  assert.notEqual(back.scope, scope);
  assert.equal((await back.write(creation(boardObject('sticky', { text: 'Retard' })), scope)).type === 'op', false);
  assert.equal((await f.call(f.owner)).data.members.some(({ facilitator }) => facilitator), false, 'le rôle d’animateur ne revient pas');
});

test('leaving while someone changes the rights ends in one clear state', async t => {
  const f = await boardWithRoles(t);
  const [left, shared] = await Promise.all([leave(f, f.editor),
    f.call(f.owner, '/share', 'POST', { email: f.editor.email, role: 'viewer' })]);
  assert.equal(left.status, 200);
  assert.equal(shared.status, 200);
  const row = f.db.prepare('SELECT role FROM board_members WHERE board_id = ? AND user_id = ?').get(f.boardId, f.editor.id);
  assert.ok(row === undefined || row.role === 'viewer', 'parti, ou réinvité en lecture ; jamais éditeur');
  assert.equal(f.scopeOf(f.editor), undefined);
  // Devenir propriétaire entre-temps ferme la porte.
  assert.equal((await f.call(f.owner, '/ownership', 'POST', { userId: f.second.id })).status, 200);
  assert.equal((await leave(f, f.second)).data.code, 'board_owner_departure');
  assert.equal((await leave(f, f.owner)).status, 200, 'l’ancien propriétaire peut partir');
});
