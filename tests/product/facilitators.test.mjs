import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boardObject, boardWithRoles, creation } from '../support/board-roles.mjs';

const zone = (text, x) => boardObject('frame', { text, x, w: 400, h: 300 });

/** Commandes d’animation : chacune rend le statut reçu par la personne qui la tente. */
const commands = {
  'lancer le minuteur': (f, person) => f.call(person, '/workshop', 'POST', { action: 'timer-start', durationSeconds: 60 }),
  'choisir le son commun': (f, person) => f.call(person, '/workshop?timerPause=1', 'POST', { action: 'timer-sound', sound: 'bell' }),
  'mettre le minuteur en pause': async (f, person) => {
    const { endsAt, timerToken } = await f.timer();
    return f.call(person, '/workshop?timerPause=1', 'POST', { action: 'timer-pause', expectedEndsAt: endsAt, expectedTimerToken: timerToken });
  },
  'reprendre le minuteur': async (f, person) => f.call(person, '/workshop?timerPause=1', 'POST',
    { action: 'timer-resume', expectedPauseToken: (await f.timer()).pauseToken }),
  'ajouter une minute': async (f, person) => {
    const { endsAt, timerToken } = await f.timer();
    return f.call(person, '/workshop?timerPause=1', 'POST', { action: 'timer-extend', expectedEndsAt: endsAt, expectedTimerToken: timerToken });
  },
  'arrêter le minuteur': (f, person) => f.call(person, '/workshop', 'POST', { action: 'timer-stop' }),
  'lancer une question à choix': (f, person) => f.call(person, '/workshop', 'POST', { action: 'vote-start', title: 'Suite ?', options: ['Oui', 'Non'] }),
  'fermer la question à choix': (f, person) => f.call(person, '/workshop', 'POST', { action: 'vote-close' }),
  'lancer un vote sur les objets': (f, person) => f.call(person, '/voting', 'POST', { action: 'start', id: f.votingId, name: 'Priorités', votes: 3,
    closers: 'owner', kinds: ['sticky'], objectIds: null }),
  'terminer ce vote': (f, person) => f.call(person, '/voting', 'POST', { action: 'close', id: f.votingId }),
  'supprimer ce vote': (f, person) => f.call(person, '/voting', 'POST', { action: 'delete', id: f.votingId }),
  'régler les outils': (f, person) => f.call(person, '/workshop/tools?participantTools=1', 'PATCH', { expectedVersion: f.toolsVersion,
    draftScope: f.scopeOf(person) ?? 'aucune', active: false, hidden: ['sticky'] }),
  'lancer le mode privé': (f, person) => f.call(person, '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }),
  'ouvrir les post-it privés à leurs auteurs': (f, person) => f.call(person, '/private-workshop', 'POST', { action: 'settings', roundId: f.roundId ?? 'aucune', allowSelfReveal: true }),
  'terminer le mode privé': (f, person) => f.call(person, '/private-workshop', 'POST', { action: 'close', roundId: f.roundId ?? 'aucune' }),
  'ajouter au plan': (f, person) => f.outline(person, 'add'),
  'retirer du plan': (f, person) => f.outline(person, 'remove'),
  'poser un verrou': async (f, person) => {
    const { data: state } = await f.call(f.owner, `/object-lock/${f.note.id}`);
    return f.call(person, `/object-lock/${f.note.id}`, 'PUT', { operationId: randomUUID(), draftScope: f.scopeOf(person) ?? 'aucune',
      expectedGeneration: state.generation, expectedToken: state.token, mode: state.mode === 'facilitator' ? 'open' : 'facilitator' });
  },
  'verrouiller plusieurs objets': async (f, person) => {
    const { data: { revision: observedRevision } } = await f.call(f.owner);
    const selection = { draftScope: f.scopeOf(person) ?? 'aucune', observedRevision, objectIds: f.pair.map(({ id }) => id) };
    const read = await f.call(person, '/object-lock?facilitator=1', 'POST', selection);
    // Sans le rôle, la lecture est déjà refusée ; l’écriture l’est aussi, avec une version inventée.
    const version = read.data?.preview?.version ?? '0'.repeat(64);
    return f.call(person, '/object-lock?facilitator=1', 'PUT', { ...selection, requestId: randomUUID(), version, mode: 'facilitator' });
  },
};

/** Codes d’un refus dû au rôle ou au droit de modifier, jamais à une commande mal formée. */
const refusals = ['forbidden', 'facilitator_required', 'presentation_outline_facilitator_required', 'voting_close_forbidden'];

async function animated(t) {
  const f = await boardWithRoles(t);
  const owner = await f.open(f.owner);
  f.note = boardObject('sticky', { text: 'Consigne' });
  f.pair = ['Un', 'Deux'].map(text => boardObject('sticky', { text }));
  for (const object of [f.note, ...f.pair]) assert.equal((await owner.write(creation(object))).type, 'op');
  const outline = async (person, action) => {
    const { data: { outline: { version } } } = await f.call(f.owner, '/presentation-outline');
    const { data: { revision } } = await f.call(f.owner);
    return f.call(person, '/presentation-outline', 'PATCH', { action, objectId: f.note.id, expectedVersion: version, observedRevision: revision,
      draftScope: f.scopeOf(person) ?? 'aucune' });
  };
  const timer = async () => (await f.call(f.owner, '/workshop?timerPause=1')).data.timer;
  /** Une version précédente transmet le tableau sans connaître la fiche d’animation. */
  const transferBefore = (from, to) => {
    const grant = f.db.prepare('UPDATE board_members SET role = ? WHERE board_id = ? AND user_id = ?');
    grant.run('editor', f.boardId, from.id);
    grant.run('owner', f.boardId, to.id);
    f.db.prepare('UPDATE boards SET owner_id = ? WHERE id = ?').run(to.id, f.boardId);
    f.db.prepare('INSERT INTO board_ownership_transfers (board_id, actor_id, target_id, created_at) VALUES (?, ?, ?, ?)').run(f.boardId, from.id, to.id, new Date().toISOString());
  };
  return Object.assign(f, { live: owner, outline, timer, transferBefore, votingId: randomUUID(), toolsVersion: 0 });
}

test('only the owner designates, and only among the people who can edit', async t => {
  const f = await boardWithRoles(t);
  const reader = await f.open(f.viewer);
  for (const actor of [f.editor, f.commenter, f.viewer]) assert.equal((await f.designate(f.editor, true, actor)).status, 403, 'un membre ne désigne pas');
  for (const actor of [f.former, f.outsider]) assert.equal((await f.designate(f.editor, true, actor)).status, 404);
  assert.equal((await f.call(null, `/facilitators/${f.editor.id}`, 'PUT', { facilitator: true })).status, 401);
  assert.equal((await f.call(f.owner, `/facilitators/${f.editor.id}`, 'PUT', { facilitator: true }, { 'X-Canevif-Account': f.editor.id })).data.code,
    'facilitator_account_changed');
  for (const body of [{}, { facilitator: 'oui' }, { facilitator: true, role: 'owner' }]) {
    assert.equal((await f.call(f.owner, `/facilitators/${f.editor.id}`, 'PUT', body)).status, 400);
  }
  for (const person of [f.viewer, f.commenter, f.owner]) assert.equal((await f.designate(person)).data.code, 'facilitator_editor_required');
  for (const person of [f.former, f.outsider]) assert.equal((await f.designate(person)).data.code, 'board_member_not_found');

  const { status, data } = await f.designate(f.facilitator);
  assert.equal(status, 200);
  assert.deepEqual(data.members.filter(({ facilitator }) => facilitator).map(({ userId }) => userId), [f.facilitator.id]);
  const { members } = await reader.next(frame => frame.type === 'members' && frame.members.some(({ facilitator }) => facilitator));
  assert.equal(members.find(({ userId }) => userId === f.facilitator.id).facilitator, true, 'chacun voit qui anime');
  assert.deepEqual(members.filter(({ email }) => email).map(({ userId }) => userId), [f.viewer.id], 'sans lire d’adresse');
  // Une personne qui anime ne transmet pas son rôle.
  assert.equal((await f.designate(f.editor, true, f.facilitator)).status, 403);
  assert.equal((await f.designate(f.facilitator, false, f.facilitator)).status, 403);
  assert.equal((await f.designate(f.facilitator)).status, 200, 'répéter la désignation ne change rien');
  assert.equal((await f.designate(f.facilitator, false)).data.members.some(({ facilitator }) => facilitator), false);
});

test('each command follows the rights table, on the server', async t => {
  const f = await animated(t);
  await f.designate(f.facilitator);
  const refused = [[f.editor, 403], [f.commenter, 403], [f.viewer, 403], [f.former, 404], [f.outsider, 404], [null, 401]];
  for (const [name, run] of Object.entries(commands)) {
    for (const [person, status] of refused) {
      const result = await run(f, person ?? { id: 'visiteur' });
      assert.equal(result.status, status, `${name} : ${result.data?.code}`);
      assert.ok({ 403: refusals, 404: ['board_not_found'], 401: ['unauthorized'] }[status].includes(result.data.code), `${name} : ${result.data.code}`);
    }
    const result = await run(f, f.facilitator);
    assert.ok([200, 201].includes(result.status), `${name} : ${result.data?.code}`);
    if (name === 'régler les outils') f.toolsVersion = result.data.workshopTools.version;
    if (name === 'lancer le mode privé') f.roundId = result.data.round.id;
  }
  // Les commandes de propriété restent fermées.
  const kept = [['', 'PATCH', { name: 'Autre nom' }], ['', 'DELETE'], ['/share', 'POST', { email: f.outsider.email, role: 'editor' }],
    [`/share?email=${encodeURIComponent(f.editor.email)}`, 'DELETE'], ['/invite', 'POST', { role: 'editor' }],
    ['/ownership', 'POST', { userId: f.facilitator.id }], ['/duplicate', 'POST', {}]];
  for (const [suffix, method, body] of kept) assert.equal((await f.call(f.facilitator, suffix, method, body)).status, 403, `${method} ${suffix}`);
  assert.equal((await f.call(f.owner)).data.board.name, 'Atelier de recette');
});

test('a facilitator settles another person’s private round without reading its notes', async t => {
  const f = await animated(t);
  await f.designate(f.facilitator);
  await f.designate(f.second);
  const change = (person, body) => f.call(person, '/private-workshop', 'POST', body);
  const started = await change(f.second, { action: 'start', anonymous: false, allowOthersToClose: false, allowSelfReveal: false });
  assert.equal(started.status, 200);
  const roundId = started.data.round.id;
  assert.equal((await change(f.editor, { action: 'save-note', roundId, noteId: randomUUID(), text: 'Texte réservé à Luc', x: 40, y: 40 })).status, 200);
  const seen = await f.call(f.facilitator, '/private-workshop');
  assert.equal(seen.data.permissions.canClose, true);
  assert.equal(JSON.stringify(seen.data).includes('réservé'), false, 'animer ne donne pas à lire');
  assert.equal((await change(f.editor, { action: 'close', roundId })).status, 403);
  // La personne qui a lancé la manche ne la conduit plus dès qu’elle perd le rôle : les notes restent cachées.
  assert.equal((await f.call(f.second, '/private-workshop')).data.permissions.canClose, true);
  await f.designate(f.second, false);
  assert.equal((await f.call(f.second, '/private-workshop')).data.permissions.canClose, false);
  for (const action of [{ action: 'settings', allowSelfReveal: true }, { action: 'close' }]) assert.equal((await change(f.second, { ...action, roundId })).status, 403, action.action);
  assert.equal((await f.objects()).some(({ text }) => text === 'Texte réservé à Luc'), false);
  assert.equal((await change(f.facilitator, { action: 'settings', roundId, allowSelfReveal: true })).status, 200);
  await f.designate(f.facilitator, false);
  assert.equal((await change(f.facilitator, { action: 'close', roundId })).status, 403, 'le retrait vaut dès la commande suivante');
  await f.designate(f.facilitator);
  assert.equal((await change(f.facilitator, { action: 'close', roundId })).status, 200);
  assert.ok((await f.objects()).some(({ text }) => text === 'Texte réservé à Luc'));
});

/** Une personne en direct, avec tout ce qu’elle a reçu. */
async function present(f, person, capabilities) {
  const live = await f.open(person, capabilities);
  const seen = [];
  live.socket.on('message', raw => seen.push(JSON.parse(raw.toString())));
  return Object.assign(live, { seen, refuses: async (message, name) => assert.equal((await live.answer(message)).code, 'forbidden', name) });
}

test('the laser follows the role live, for every tab', async t => {
  const f = await animated(t);
  await f.designate(f.facilitator);
  const reader = await present(f, f.viewer);
  const laser = x => ({ type: 'laser', points: [{ x, y: 0 }, { x: x + 4, y: 6 }] });
  const trailAt = x => reader.next(frame => frame.type === 'laser' && frame.trails.some(({ points }) => points[0].x === x));
  for (const [name, person] of Object.entries({ éditeur: f.editor, commentateur: f.commenter, lecteur: f.viewer })) {
    // Un onglet resté ouvert depuis la version précédente n’annonce rien de plus.
    for (const live of [await present(f, person), await present(f, person, [])]) await live.refuses(laser(-50), name);
  }
  const leader = await present(f, f.facilitator);
  leader.send(laser(10));
  assert.equal((await trailAt(10)).trails.some(({ userId }) => userId === f.facilitator.id), true);
  await f.designate(f.facilitator, false);
  await leader.refuses(laser(20), 'après retrait');
  f.live.send(laser(30));
  await trailAt(30);
  assert.deepEqual(reader.seen.filter(({ type }) => type === 'laser').flatMap(({ trails }) => trails.map(({ points }) => points[0].x)).filter(x => ![10, 30].includes(x)), []);
});

test('gathering, holding the view and hiding the pointers follow the role live', { timeout: 20_000 }, async t => {
  const f = await animated(t);
  const following = ['followControls'];
  await f.designate(f.facilitator);
  const [host, leader, editor, reader] = [await present(f, f.owner, following), await present(f, f.facilitator, following),
    await present(f, f.editor, following), await present(f, f.viewer, following)];
  const gather = { type: 'focus-request', mode: 'gather' };
  const reserved = [gather, { ...gather, userId: f.owner.id }, { type: 'follow-hold', active: true }, { type: 'cursor-policy', animatorsOnly: true }];
  for (const [name, person] of Object.entries({ éditeur: editor, lecteur: reader, commentateur: await present(f, f.commenter, following) })) {
    for (const message of reserved) await person.refuses(message, `${name} : ${message.type}`);
  }
  assert.equal(host.seen.some(({ type }) => type === 'focus-request'), false);

  leader.send(gather);
  assert.equal((await reader.next(frame => frame.type === 'focus-request')).mode, 'gather');
  reader.send({ type: 'follow', userId: f.facilitator.id });
  await leader.next(frame => frame.type === 'followers' && frame.count === 1);
  leader.send({ type: 'follow-hold', active: true });
  await reader.next(frame => frame.type === 'follow-hold' && frame.active);
  leader.send({ type: 'cursor-policy', animatorsOnly: true });
  await reader.next(frame => frame.type === 'cursor-policy' && frame.animatorsOnly);
  const placeOf = (person, x) => frame => frame.type === 'presence' && frame.peers.some(peer => peer.userId === person.id && peer.x === x && peer.active === (x !== 0));
  leader.send({ type: 'presence', x: 41, y: 12 });
  await reader.next(placeOf(f.facilitator, 41));

  // Le retrait rend sa vue au groupe et cache aussitôt le curseur ; le réglage tient, une autre personne anime encore.
  const mark = reader.seen.length;
  const [freed, hidden] = [reader.fresh(frame => frame.type === 'follow-hold' && !frame.active), reader.fresh(placeOf(f.facilitator, 0))];
  await f.designate(f.facilitator, false);
  await Promise.all([freed, hidden]);
  leader.send({ type: 'presence', x: 77, y: 12 });
  for (const message of reserved) await leader.refuses(message, `après retrait : ${message.type}`);
  host.send({ type: 'cursor-policy', animatorsOnly: false });
  await reader.next(frame => frame.type === 'cursor-policy' && !frame.animatorsOnly);
  leader.send({ type: 'presence', x: 9, y: 12 });
  await reader.next(placeOf(f.facilitator, 9));
  const places = reader.seen.slice(mark).filter(({ type }) => type === 'presence').map(({ peers }) => peers.find(({ userId }) => userId === f.facilitator.id)?.x);
  assert.deepEqual([...new Set(places)].filter(x => ![0, 9, 41].includes(x)), [], 'une place cachée ne paraît jamais');

  // Un ancien onglet ne sait que demander : la même demande rassemble avec le rôle, et propose sans lui.
  await f.designate(f.second);
  for (const [person, mode] of [[f.second, 'gather'], [f.editor, 'ask']]) {
    const asked = reader.fresh(frame => frame.type === 'focus-request' && frame.userId === person.id);
    (await present(f, person, [])).send({ type: 'focus-request' });
    assert.equal((await asked).mode, mode);
  }
});

test('the plan stays readable by everyone, and its lines and instructions belong to the facilitators', async t => {
  const f = await animated(t);
  await f.designate(f.facilitator);
  const pinned = await f.outline(f.facilitator, 'add');
  assert.equal(pinned.status, 200, pinned.data?.code);
  const { version, steps: [step] } = pinned.data.outline;
  for (const person of [f.owner, f.editor, f.commenter, f.viewer]) {
    assert.deepEqual((await f.call(person, '/presentation-outline')).data.outline.steps.map(({ id }) => id), [f.note.id]);
  }
  const { data: { revision } } = await f.call(f.owner);
  const consigne = person => f.call(person, '/presentation-outline/instructions', 'PATCH', { objectId: step.id, generation: step.generation, text: 'Accueillir le groupe',
    expectedVersion: null, expectedOutlineVersion: version, observedRevision: revision, draftScope: f.scopeOf(person) ?? 'aucune' });
  for (const person of [f.editor, f.commenter, f.viewer]) assert.equal((await consigne(person)).status, 403);
  const refused = await f.outline(f.editor, 'remove');
  assert.deepEqual([refused.status, refused.data.code], [403, 'presentation_outline_facilitator_required']);
  assert.equal((await consigne(f.facilitator)).status, 200);
  await f.designate(f.facilitator, false);
  assert.equal((await f.outline(f.facilitator, 'remove')).status, 403, 'le retrait vaut dès la commande suivante');
  assert.equal((await f.call(f.viewer, '/presentation-outline')).data.outline.steps.length, 1);
});

test('a facilitator leads the breakout groups until the role is withdrawn', async t => {
  const f = await animated(t);
  await f.designate(f.facilitator);
  const rooms = [zone('Table 1', 600), zone('Table 2', 1200)];
  for (const room of rooms) await f.live.write(creation(room));
  const [leader, member] = await Promise.all([f.open(f.facilitator), f.open(f.editor)]);
  const start = scope => ({ type: 'breakout-start', draftScope: scope, rooms: rooms.map(({ id, text }) => ({ frameId: id, name: text })), assignments: [] });
  assert.equal((await member.answer(start(member.scope))).code, 'breakout_owner_required');
  leader.send(start(leader.scope));
  const { session } = await leader.next(frame => frame.type === 'breakout-state' && frame.session);
  assert.equal(session.canControl, true);
  assert.equal(session.host.id, f.facilitator.id);
  assert.equal((await member.next(frame => frame.type === 'breakout-state' && frame.session)).session.canControl, undefined);
  const assign = { type: 'breakout-assign', draftScope: f.live.scope, id: session.id, userId: f.editor.id, frameId: rooms[0].id };
  assert.equal((await f.live.answer(assign)).code, 'breakout_owner_required', 'une seule personne conduit la séance');
  await f.designate(f.facilitator, false);
  assert.equal((await member.next(frame => frame.type === 'breakout-state' && !frame.session)).session, null, 'la séance ferme avec le rôle');

  await f.designate(f.facilitator);
  leader.send(start(leader.scope));
  const reopened = await leader.next(frame => frame.type === 'breakout-state' && frame.session && frame.session.id !== session.id);
  await f.live.answer({ type: 'breakout-stop', draftScope: f.live.scope, id: reopened.session.id }, frame => frame.type === 'breakout-state' && !frame.session);

  // Le tableau a changé de propriétaire ailleurs : la connexion ouverte avant ne garde pas la conduite des groupes.
  f.transferBefore(f.owner, f.second);
  const denied = await f.live.answer(start(f.live.scope), frame => frame.type === 'error' || frame.type === 'breakout-state' && Boolean(frame.session));
  assert.equal(denied.code, 'breakout_owner_required');
});

test('the role never survives a lost right, a transfer or an archive', async t => {
  const f = await animated(t);
  const start = person => commands['lancer le minuteur'](f, person);
  const facilitators = async () => (await f.call(f.owner)).data.members.filter(({ facilitator }) => facilitator).map(({ name }) => name).sort();
  await f.designate(f.facilitator);
  await f.share(f.facilitator, 'viewer');
  assert.equal((await start(f.facilitator)).status, 403);
  await f.share(f.facilitator, 'editor');
  assert.equal((await start(f.facilitator)).status, 403, 'retrouver le droit de modifier ne rend pas le rôle');
  assert.deepEqual(await facilitators(), []);

  // Même retrait fait par une version précédente, qui ne connaît pas la fiche : seule la portée change.
  await f.designate(f.facilitator);
  f.db.prepare('UPDATE board_draft_scopes SET draft_scope = ? WHERE board_id = ? AND user_id = ?').run(randomUUID(), f.boardId, f.facilitator.id);
  assert.equal((await start(f.facilitator)).status, 403);
  assert.deepEqual(await facilitators(), []);

  await f.designate(f.facilitator);
  await f.revoke(f.facilitator);
  assert.equal((await start(f.facilitator)).status, 404);
  await f.share(f.facilitator, 'editor');
  assert.equal((await start(f.facilitator)).status, 403);

  await f.designate(f.facilitator);
  await f.designate(f.second);
  assert.deepEqual(await facilitators(), ['Alix', 'Ciel']);
  assert.equal((await f.call(f.owner, '/ownership', 'POST', { userId: f.facilitator.id })).status, 200);
  assert.equal((await start(f.owner)).status, 403, 'l’ancien propriétaire redevient simple éditeur');
  assert.equal((await start(f.facilitator)).status, 200);
  assert.equal((await f.call(f.facilitator, '/ownership', 'POST', { userId: f.owner.id })).status, 200);
  assert.equal((await start(f.facilitator)).status, 403, 'rendre la propriété ne rend pas une ancienne désignation');
  assert.equal((await start(f.second)).status, 200);

  // Transmis par une version précédente, qui ne connaît pas la fiche : les désignations tombent, et ne reviennent pas avec l’ancien propriétaire.
  f.transferBefore(f.owner, f.editor);
  assert.equal((await start(f.second)).status, 403);
  f.transferBefore(f.editor, f.owner);
  assert.equal((await start(f.second)).status, 403);
  assert.deepEqual(await facilitators(), []);
  await f.designate(f.second);
  assert.deepEqual(await facilitators(), ['Alix']);

  assert.equal((await f.call(f.owner, '', 'DELETE')).status, 200);
  assert.equal(f.db.prepare("SELECT count(*) AS total FROM board_activities WHERE json_type(settings, '$.facilitation.members') IS NOT NULL").get().total, 0);
});

test('two facilitators never overwrite each other', async t => {
  const f = await animated(t);
  // Deux désignations simultanées sont gardées toutes les deux.
  assert.deepEqual((await Promise.all([f.designate(f.facilitator), f.designate(f.second)])).map(({ status }) => status), [200, 200]);
  const both = [f.facilitator, f.second];
  assert.equal((await f.call(f.owner)).data.members.filter(({ facilitator }) => facilitator).length, 2);

  const tools = await Promise.all(both.map((person, index) => f.call(person, '/workshop/tools?participantTools=1', 'PATCH', {
    expectedVersion: 0, draftScope: f.scopeOf(person), active: true, hidden: [['sticky'], ['text']][index] })));
  assert.deepEqual(tools.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(tools.find(({ status }) => status === 409).data.code, 'workshop_tools_changed');
  const kept = tools.find(({ status }) => status === 200).data.workshopTools;
  assert.deepEqual((await f.call(f.viewer, '/workshop/tools?participantTools=1')).data.workshopTools, kept);

  const { data: { timer } } = await f.call(f.facilitator, '/workshop?timerPause=1', 'POST', { action: 'timer-start', durationSeconds: 300 });
  const extended = await Promise.all(both.map(person => f.call(person, '/workshop?timerPause=1', 'POST',
    { action: 'timer-extend', expectedEndsAt: timer.endsAt, expectedTimerToken: timer.timerToken })));
  assert.deepEqual(extended.map(({ status }) => status).sort(), [200, 409], 'une minute ajoutée, pas deux');

  // Une page en retard n’arrête ni le minuteur ni la question que l’autre vient de lancer.
  const act = (person, action) => f.call(person, '/workshop?timerPause=1', 'POST', action);
  const { data: { timer: seen } } = await act(f.facilitator, { action: 'timer-start', durationSeconds: 60 });
  const { data: { timer: running } } = await act(f.second, { action: 'timer-start', durationSeconds: 120, expectedPhaseToken: seen.timerToken });
  for (const action of [{ action: 'timer-stop' }, { action: 'timer-start', durationSeconds: 30 }]) {
    for (const expectedPhaseToken of [seen.timerToken, null]) {
      const late = await act(f.facilitator, { ...action, expectedPhaseToken });
      assert.equal(late.status, 409, late.data?.code);
    }
  }
  assert.equal((await f.call(f.viewer, '/workshop?timerPause=1')).data.timer.endsAt, running.endsAt, 'état inchangé');
  assert.equal((await act(f.facilitator, { action: 'timer-stop', expectedPhaseToken: running.timerToken })).status, 200);
  const ask = title => act(f.second, { action: 'vote-start', title, options: ['Oui', 'Non'] });
  const { data: { vote: first } } = await ask('Première ?');
  await act(f.second, { action: 'vote-close', expectedVoteId: first.id });
  const { data: { vote: next } } = await ask('Seconde ?');
  assert.equal((await act(f.facilitator, { action: 'vote-close', expectedVoteId: first.id })).data.code, 'vote_changed');
  assert.equal((await f.call(f.viewer, '/workshop')).data.vote.id, next.id);
  assert.equal((await act(f.facilitator, { action: 'vote-close', expectedVoteId: next.id })).status, 200);

  const votes = await Promise.all(both.map(person => f.call(person, '/voting', 'POST', { action: 'start', id: randomUUID(), name: `Vote de ${person.name}`,
    votes: 2, closers: 'owner', kinds: ['sticky'], objectIds: null })));
  assert.deepEqual(votes.map(({ status }) => status).sort(), [200, 409]);

  // Retirer le rôle pendant une commande : l’une des deux passe d’abord, jamais un état mélangé.
  const [withdrawn, late] = await Promise.all([f.designate(f.second, false), f.call(f.second, '/workshop', 'POST', { action: 'timer-stop' })]);
  assert.equal(withdrawn.status, 200);
  assert.ok([200, 403].includes(late.status));
  assert.equal((await f.call(f.second, '/workshop', 'POST', { action: 'timer-stop' })).status, 403);
});

test('a burst of commands or a stale account stops at the door', async t => {
  const f = await animated(t);
  await f.designate(f.facilitator);
  const stop = headers => f.call(f.facilitator, '/workshop', 'POST', { action: 'timer-stop' }, headers);
  assert.equal((await stop({ 'X-Canevif-Account': f.owner.id })).data.code, 'workshop_account_changed');
  const replies = await Promise.all(Array.from({ length: 64 }, () => stop()));
  const statuses = replies.map(({ status }) => status);
  assert.equal(statuses.filter(status => status === 200).length, 60);
  assert.deepEqual(replies.filter(({ status }) => status !== 200).map(({ data }) => data.code), Array(4).fill('rate_limited'));
  assert.equal((await commands['arrêter le minuteur'](f, f.owner)).status, 200, 'les autres personnes ne sont pas freinées');

  // Une personne sans le rôle est freinée aussi, et chaque réglage des outils compte.
  const codes = async run => (await Promise.all(Array.from({ length: 64 }, run))).map(({ data }) => data.code).reduce((counts, code) => ({ ...counts, [code]: (counts[code] ?? 0) + 1 }), {});
  assert.deepEqual(await codes(() => f.call(f.editor, '/workshop', 'POST', { action: 'timer-stop' })), { forbidden: 60, rate_limited: 4 });
  const settings = { expectedVersion: 7, draftScope: f.scopeOf(f.facilitator), active: true, hidden: ['sticky'] };
  assert.deepEqual(await codes(() => f.call(f.facilitator, '/workshop/tools?participantTools=1', 'PATCH', settings)), { workshop_tools_changed: 60, rate_limited: 4 });
});

test('the owner keeps at most fifty facilitators', async t => {
  const f = await animated(t);
  const insertUser = f.db.prepare('INSERT INTO users (id, email, name, password_hash) SELECT ?, ?, ?, password_hash FROM users WHERE id = ?');
  const people = Array.from({ length: 51 }, (_, index) => ({ id: randomUUID(), email: `p${index}@recette.example.test`, name: `Personne ${index}` }));
  for (const { id, email, name } of people) insertUser.run(id, email, name, f.owner.id);
  for (const person of people) await f.share(person, 'editor');
  for (const person of people.slice(0, 50)) assert.equal((await f.designate(person)).status, 200);
  assert.equal((await f.designate(people[50])).data.code, 'facilitator_limit');
  assert.equal((await f.designate(people[0], false)).status, 200);
  assert.equal((await f.designate(people[50])).status, 200);
});

test('the common sound reaches everyone with the timer', async t => {
  const f = await animated(t);
  await f.designate(f.facilitator);
  const reader = await f.open(f.viewer);
  assert.equal(reader.snapshot.workshopTimer.sound, undefined, 'carillon tant que rien n’est choisi');
  const choose = (person, sound) => f.call(person, '/workshop?timerPause=1', 'POST', { action: 'timer-sound', sound });
  for (const sound of ['klaxon', undefined, 1]) assert.equal((await choose(f.owner, sound)).status, 400);
  assert.equal((await choose(f.facilitator, 'bell')).data.timer.sound, 'bell');
  assert.equal((await reader.next(frame => frame.type === 'workshop-timer')).timer.sound, 'bell');
  await f.call(f.owner, '/workshop', 'POST', { action: 'timer-start', durationSeconds: 60 });
  const running = await reader.next(frame => frame.type === 'workshop-timer' && frame.timer.endsAt);
  assert.equal(running.timer.sound, 'bell');
  assert.equal((await choose(f.owner, 'none')).data.timer.endsAt, running.timer.endsAt, 'changer de son ne touche pas au temps');
  assert.equal((await f.open(f.editor)).snapshot.workshopTimer.sound, 'none');
  await choose(f.owner, 'chime');
  assert.equal((await f.call(f.viewer, '/workshop?timerPause=1')).data.timer.sound, undefined);
});

test('the facilitation sheet stays out of activities and votes', async t => {
  const f = await animated(t);
  await f.designate(f.facilitator);
  await f.call(f.facilitator, '/workshop', 'POST', { action: 'timer-sound', sound: 'marimba' });
  const [row] = f.db.prepare('SELECT ordinal, closed_at, settings FROM board_activities WHERE board_id = ?').all(f.boardId);
  assert.ok(row.ordinal < 0 && row.closed_at);
  assert.equal(row.settings.includes(f.scopeOf(f.facilitator)), false, 'la portée d’écriture n’est gardée qu’en empreinte');
  const activities = await f.call(f.editor, '/activities');
  assert.equal(activities.data.activity ?? null, null);
  assert.equal(JSON.stringify((await f.call(f.editor, '/activities/history')).data).includes('animation'), false);
  assert.deepEqual((await f.call(f.editor, '/voting/history')).data.sessions, []);
  assert.equal((await f.call(f.editor, '/voting')).data.last, null);
  const question = { action: 'start', id: randomUUID(), kind: 'text', prompt: 'Une idée ?', settings: {} };
  assert.equal((await f.call(f.editor, '/activities', 'POST', question)).status, 200);
  assert.equal((await f.call(f.facilitator, '/workshop', 'POST', { action: 'timer-sound', sound: 'chime' })).status, 200);
  await f.designate(f.facilitator, false);
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_activities WHERE ordinal < 0').get().total, 0, 'sans réglage, pas de fiche');
});
