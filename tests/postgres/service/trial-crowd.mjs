/**
 * Une salle pleine pendant qu’on malmène les pods : cent vingt pages écrivent sur un tableau, un atelier est en cours sur deux autres,
 * des personnes sont retirées. Ne connaît que des adresses : des processus sur ce poste (pod-trials.test.mjs) ou un vrai cluster (tests/kubernetes/epreuves.mjs).
 *
 * Ce qui se vérifie : une écriture confirmée reste, une seule fois ; après la réponse à un retrait, la personne ne reçoit plus rien d’écrit ensuite et
 * n’entre plus nulle part ; une présentation en pause ne se découvre pas ; une note privée ne va à personne d’autre.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { request } from '../../product/support.mjs';

// Celles de la vraie page (src/App.tsx) : sans les trois dernières, le serveur la prend pour une page d’avant la 1.0.0 et relit la base à chaque texte.
const abilities = 'presentationVeil=1&presentationComments=1&presentationCommentPosting=1&followControls=1&cursorPaths=1&tableViews=1&dynamicTables=1&largeTables=1';
const at = (values, part) => values.length ? Math.round(values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * part))]) : undefined;
/** Les patiences de la vraie page : ouvrir une liaison, attendre la réponse à une écriture (src/live-silence.ts), attendre une demande. */
const opening = 15_000;
const answering = 20_000;
const asking = 10_000;

/** Avec une adresse publique, Canevif n’admet que les pages qu’il a servies. */
const ask = (url, path, options = {}) => Promise.race([request(url, path, { ...options, headers: { Origin: url, ...options.headers } }), pause(asking, undefined, { ref: false }).then(() => { throw new Error('sans réponse'); })]);
/** Une demande que la page refait jusqu’à recevoir une vraie réponse, comme l’application le fait sur 503. */
export async function insist(entries, path, options, limit = 40_000) {
  const end = performance.now() + limit;
  for (let turn = 0; ; turn++) {
    const servers = entries();
    const answer = await ask(servers[turn % servers.length], path, options).catch(error => ({ status: 0, data: error.message }));
    if (answer.status && answer.status < 500 && answer.status !== 429) return answer;
    if (performance.now() > end) throw new Error(`${path} : ${answer.status} ${JSON.stringify(answer.data)}`);
    await pause(200);
  }
}

/** Fait entrer des personnes par un lien d’invitation, le seul chemin admis avec des cookies de production. */
export async function invite(entries, owner, board, people) {
  for (const person of people) {
    const { status, data } = await insist(entries, `/api/boards/${board}/invite`, { cookie: owner.cookie, method: 'POST', body: { role: 'editor' } });
    assert.ok(status < 300, `${status} ${JSON.stringify(data)}`);
    const taken = await insist(entries, '/api/invites/redeem', { cookie: person.cookie, method: 'POST', body: { token: data.token } });
    assert.ok(taken.status < 300, `${taken.status} ${JSON.stringify(taken.data)}`);
  }
}

/** Garde une liaison ouverte : se reconnecte seule, là où une adresse la prend. `from(index)` : l’adresse de ce poste, si le Service s’en sert pour choisir le pod. */
function line(entries, board, person, index, { from, onMessage, onOpen = () => {}, onClose = () => {} }) {
  const page = { person, index, tab: randomUUID(), socket: undefined, scope: undefined, stopped: false, codes: [], arrivals: 0 };
  page.send = message => { if (page.socket?.readyState === WebSocket.OPEN) page.socket.send(JSON.stringify(message)); };
  page.working = (async () => {
    for (let turn = index; !page.stopped; turn++) {
      const servers = entries();
      const url = servers[turn % servers.length];
      const socket = new WebSocket(`${url.replace(/^http/u, 'ws')}/api/boards/${board}/live?${abilities}&account=${person.id}&page=canevif&tab=${page.tab}`,
        { headers: { Cookie: person.cookie, Origin: url }, handshakeTimeout: opening, localAddress: from?.(index) });
      page.socket = socket;
      let heard = performance.now();
      const silence = setInterval(() => { if (!page.pending) heard = performance.now(); else if (performance.now() - heard > answering) socket.terminate(); }, 1000);
      socket.on('error', () => {});
      socket.on('message', raw => {
        heard = performance.now();
        const text = raw.toString();
        if (!page.scope || text.startsWith('{"type":"snapshot"')) {
          const message = JSON.parse(text);
          if (message.type === 'snapshot') { page.scope = message.draftScope; page.arrivals++; onMessage(page, message, text); onOpen(page); return; }
        }
        onMessage(page, undefined, text);
      });
      const code = await new Promise(resolve => socket.once('close', resolve));
      clearInterval(silence);
      page.scope = undefined;
      if (page.stopped) return;
      page.codes.push(code);
      onClose(page, code);
      await pause(page.outcast ? 1000 : 100 + Math.random() * 300);
    }
  })();
  page.stop = async () => { page.stopped = true; page.socket?.terminate(); await page.working; };
  return page;
}

/**
 * `entries()` : adresses où se présenter en ce moment. `people` : personnes qui modifient déjà `board`, la première en est propriétaire.
 * Chaque page fait une écriture toutes les `pace` ms : sa propre note huit fois sur dix, une note de plus sinon.
 */
export async function crowd({ entries, from, people, board, count = 120, pace = 1500 }) {
  const [owner] = people;
  const started = (await insist(entries, `/api/boards/${board}`, { cookie: owner.cookie })).data;
  const failures = [];
  const outcasts = [];
  const born = new Map(); // Écriture → instant de son premier envoi.
  let phase;
  const phases = [];
  /** CANEVIF_SUIVI=1 : dit où l’on en est, une fois par seconde. */
  const follow = process.env.CANEVIF_SUIVI && setInterval(() => console.error(phase.name, Math.round(performance.now() - phase.at), 'ms', phase.delays.length, 'écrites', pages.filter(page => page.scope).length, 'là', pages.filter(page => page.pending && !page.outcast).length, 'attendent', JSON.stringify(phase.codes), failures.length), 1000).unref();
  const enter = name => { phase = { name, at: performance.now(), delays: [], codes: {}, asked: 0, refused: [], longest: 0 }; phases.push(phase); };
  enter('départ');

  const settle = (page, text) => {
    const { pending } = page;
    if (!pending || !text.includes(pending.op.id)) return;
    if (text.startsWith('{"type":"error"')) {
      const { code } = JSON.parse(text);
      phase.codes[code] = (phase.codes[code] ?? 0) + 1;
      setTimeout(() => push(page), 200);
      return;
    }
    page.pending = undefined;
    if (pending.op.kind === 'create') page.created.push(pending.op.object.id);
    page.confirmed++;
    page.last = pending.text;
    phase.delays.push(performance.now() - pending.due);
    pending.done();
  };
  const push = page => { if (page.pending && page.scope) page.send({ type: 'op', draftScope: page.scope, op: page.pending.op }); };
  const watched = (page, whole, text) => {
    if (page.outcast) {
      // Ce qui était déjà en route date d’avant la réponse ; rien d’écrit après elle ne doit arriver.
      if (whole) failures.push(`${page.person.name} est rentré après son retrait`);
      for (const [, id] of text.matchAll(/"id":"([a-f0-9-]{36})"/gu)) if (born.get(id) > page.outcast) { failures.push(`${page.person.name} a reçu une écriture faite après son retrait`); break; }
    }
    settle(page, text);
  };
  const pages = Array.from({ length: count }, (_, index) => {
    const page = line(entries, board, people[index % people.length], index, {
      from, onMessage: watched, onOpen: push, onClose: ({ outcast }, code) => { if (!outcast) phase.codes[code] = (phase.codes[code] ?? 0) + 1; },
    });
    return Object.assign(page, { note: randomUUID(), created: [], confirmed: 0, last: undefined, pending: undefined });
  });
  const until = async (ready, limit, what) => { for (const end = performance.now() + limit; !ready();) { if (performance.now() > end) throw new Error(`${typeof what === 'function' ? what() : what} : trop long`); await pause(50); } };
  const absent = () => pages.filter(({ scope }) => !scope);
  await until(() => !absent().length, 60_000, () => `entrée des pages, ${absent().length} sur ${count} absentes, fermetures ${JSON.stringify(phase.codes)}`);

  let writing = true;
  const writers = pages.map(async page => {
    await pause(page.index * pace / count);
    for (let turn = 0, due = performance.now(); writing && !page.outcast; turn++, due = Math.max(due + pace, performance.now() - pace)) {
      await pause(Math.max(0, due - performance.now()));
      if (page.outcast) break;
      const text = `Page ${page.index}, geste ${turn}`;
      const box = { type: 'sticky', x: page.index * 90, y: turn * 7, w: 80, h: 60, text };
      const op = { id: randomUUID(), ...turn === 0 ? { kind: 'create', object: { id: page.note, ...box } } : turn % 10 === 0 || turn % 10 === 5 ? { kind: 'create', object: { id: randomUUID(), ...box } }
        : { kind: 'update', objectId: page.note, patch: { text } } };
      born.set(op.id, performance.now());
      const settled = Promise.withResolvers();
      page.pending = { op, due: performance.now(), done: settled.resolve, text: op.kind === 'create' && turn ? page.last : text };
      page.release = settled.resolve;
      page.send({ type: 'presence', x: turn, y: page.index, active: true });
      push(page);
      await settled.promise;
    }
  });
  /** Les demandes ordinaires d’une page : la liste des tableaux, sur une connexion neuve ou gardée. */
  const requests = (async () => {
    for (let turn = 0, failing; writing; turn++) {
      const servers = entries();
      const { status } = await ask(servers[turn % servers.length], '/api/boards', { cookie: owner.cookie, headers: turn % 2 ? { Connection: 'close' } : {} }).catch(error => ({ status: error.cause?.code ?? error.name }));
      phase.asked++;
      if (status === 200) failing = undefined;
      else { failing ??= performance.now(); phase.refused.push(status); phase.longest = Math.max(phase.longest, performance.now() - failing); }
      await pause(100);
    }
  })();

  return {
    pages, failures, enter,
    /** Retire une personne, puis essaie sans fin de la faire rentrer par chaque adresse. */
    async dismiss() {
      const person = people[people.length - 1 - outcasts.length];
      assert.ok(person !== owner);
      const from = performance.now();
      const { status, data } = await insist(entries, `/api/boards/${board}/share?member=${person.id}`, { cookie: owner.cookie, method: 'DELETE' });
      // Une réponse perdue puis redemandée trouve la personne déjà partie.
      assert.ok(status === 200 || status === 404, JSON.stringify(data));
      const done = performance.now();
      const outcast = { person, tries: 0 };
      outcasts.push(outcast);
      for (const page of pages) if (page.person === person) { page.outcast = done; page.release?.(); }
      outcast.trying = (async () => {
        while (writing) {
          for (const url of entries()) {
            const answer = await ask(url, `/api/boards/${board}`, { cookie: person.cookie }).catch(() => ({ status: 0 }));
            outcast.tries++;
            if (answer.status === 200) failures.push(`${person.name} lit encore le tableau après son retrait`);
          }
          await pause(250);
        }
      })();
      return Math.round(done - from);
    },
    /** Attend que toutes les pages en règle soient là et sans rien en attente depuis moins longtemps que `calm`. */
    settled: () => until(() => pages.every(page => page.outcast || page.scope && (!page.pending || performance.now() - page.pending.due < 1500)), 60_000, 'retour au calme'),
    async finish() {
      writing = false;
      clearInterval(follow);
      await until(() => pages.every(page => page.outcast || !page.pending), 60_000, 'dernières confirmations');
      await Promise.all([...writers, requests, ...outcasts.map(({ trying }) => trying)]);
      const { data } = await insist(entries, `/api/boards/${board}`, { cookie: owner.cookie });
      const kept = new Map(data.objects.map(object => [object.id, object]));
      const valid = pages.filter(({ outcast }) => !outcast);
      let lost = 0;
      for (const page of pages) {
        lost += page.created.filter(id => !kept.has(id)).length;
        if (page.last !== undefined && kept.get(page.note)?.text !== page.last && !page.outcast) lost++;
      }
      const confirmed = pages.reduce((sum, page) => sum + page.confirmed, 0);
      // Chaque écriture fait une révision et une seule. Seule celle qu’une personne retirée attendait encore a un sort inconnu.
      const written = data.revision - started.revision;
      const unknown = pages.filter(page => page.outcast && page.pending).length;
      const doubled = Math.max(0, written - confirmed - unknown);
      await Promise.all(pages.map(page => page.stop()));
      return { pages: valid.length, confirmed, written, unknown, lost, doubled, missing: Math.max(0, confirmed - written), outcasts: outcasts.map(({ person, tries }) => ({ name: person.name, tries })), failures,
        phases: phases.map(({ name, delays, codes, asked, refused, longest }, index) => ({ name, seconds: Math.round(((phases[index + 1]?.at ?? performance.now()) - phases[index].at) / 1000),
          confirmed: delays.length, p50: at(delays, .5), p95: at(delays, .95), max: at(delays, 1), codes, asked, refused, outage: Math.round(longest) })) };
    },
  };
}

/** Un atelier en cours sur deux tableaux : une présentation en pause sur une zone à ne pas montrer, une manche privée où chacun a sa note. */
export async function workshops({ entries, from, people, seats = 24 }) {
  const [host] = people;
  const failures = [];
  const call = (person, path, body) => insist(entries, path, { cookie: person.cookie, method: body ? 'POST' : 'GET', body });
  const until = async (ready, what, limit = 30_000) => { for (const end = performance.now() + limit; !await ready();) { if (performance.now() > end) throw new Error(`atelier, ${what} : trop long. ${told()}`); await pause(50); } };
  const told = () => JSON.stringify(stage.map(({ scope, shown, arrivals, refusal }) => [Boolean(scope), shown && [shown.id, shown.step, shown.veiled, shown.canControl, shown.frameId], arrivals, refusal]));
  const boards = [];
  for (const name of ['Présentation', 'Manche']) {
    const objects = ['Accueil', 'Zone cachée'].map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: index * 500, y: 0, w: 420, h: 270 }));
    const made = await call(host, '/api/boards/import', { name, objects });
    assert.equal(made.status, 201, JSON.stringify(made.data));
    boards.push(made.data.board.id);
    await invite(entries, host, made.data.board.id, people.slice(1));
  }
  const [shownBoard, roundBoard] = boards;
  let veiled = false;
  let round;
  const stage = Array.from({ length: seats }, (_, index) => line(entries, shownBoard, people[index % people.length], index, { from, onClose(page) { page.shown = undefined; }, onMessage(page, whole, text) {
    if (whole) {
      page.objects ??= whole.objects;
      if (whole.presentationIdle !== false) { page.shown = null; if (veiled) failures.push('le tableau s’est montré sans la présentation en pause'); }
      return;
    }
    if (text.startsWith('{"type":"error"')) page.refusal = text;
    if (!text.startsWith('{"type":"shared-presentation"')) return;
    page.shown = JSON.parse(text).presentation;
    if (veiled && !page.shown?.veiled) failures.push('la pause s’est levée toute seule');
  } }));
  const booths = Array.from({ length: seats }, (_, index) => line(entries, roundBoard, people[index % people.length], index, { from, onMessage(page, whole, text) {
    if (whole) page.private = whole.privateRoundActive;
    for (const [, author] of text.matchAll(/Confidence (\d+)/gu)) if (Number(author) !== people.indexOf(page.person)) failures.push('une note privée est partie à une autre personne');
  } }));
  await until(() => [...stage, ...booths].every(({ scope }) => scope), 'entrée');
  const command = (type, fields) => stage[0].send({ type, draftScope: stage[0].scope, ...fields });
  command('shared-presentation-start');
  await until(() => stage.every(({ shown }) => shown), 'présentation');
  const { id } = stage[0].shown;
  const secret = stage[0].objects.find(({ text }) => text === 'Zone cachée').id;
  command('shared-presentation-veil', { id, step: 0, veiled: true });
  await until(() => stage.every(({ shown }) => shown.veiled), 'pause');
  veiled = true;
  command('shared-presentation-frame', { id, step: 1, frameId: secret });
  await until(() => stage.every(({ shown }) => shown.step === 2 && shown.frameId === secret), 'zone cachée');
  round = (await call(host, `/api/boards/${roundBoard}/private-workshop`, { action: 'start', anonymous: true, allowOthersToClose: false })).data.round.id;
  for (const [index, person] of people.entries()) {
    const kept = await call(person, `/api/boards/${roundBoard}/private-workshop`, { action: 'save-note', roundId: round, noteId: `note-${index}`, text: `Confidence ${index}`, x: 0, y: 0 });
    assert.equal(kept.status, 200, JSON.stringify(kept.data));
  }
  return {
    failures, stage,
    /** Chacun a retrouvé sa place, l’animateur lève la pause, chacun relit sa note et elle seule. */
    async finish() {
      await until(() => stage.every(({ shown }) => shown?.id === id && shown.veiled) && stage[0].shown.canControl, 'retour de la présentation');
      if (stage.filter(({ shown }) => shown.canControl).length !== 1) failures.push('plusieurs onglets animent');
      veiled = false;
      let sent;
      await until(() => {
        const [page] = stage;
        // Partie avec une liaison qui se coupait, la commande se redemande, comme le ferait l’animateur. Sur la même liaison, une seule doit suffire.
        if (sent !== page.arrivals && page.shown?.veiled && page.shown.canControl) { sent = page.arrivals; command('shared-presentation-veil', { id, step: page.shown.step, veiled: false }); }
        return stage.every(({ shown }) => shown?.frameId === secret && !shown.veiled);
      }, 'fin de la pause');
      for (const [index, person] of people.entries()) {
        const { data } = await call(person, `/api/boards/${roundBoard}/private-workshop`);
        if (data.round?.id !== round || data.notes?.length !== 1 || data.notes[0].text !== `Confidence ${index}`) failures.push(`la note privée ${index} ne se relit pas`);
      }
      await Promise.all([...stage, ...booths].map(page => page.stop()));
      return { arrivals: [...stage, ...booths].reduce((sum, { arrivals }) => sum + arrivals - 1, 0), failures };
    },
  };
}
