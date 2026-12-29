/** Une page qui coupe elle-même sa liaison morte (code 4006, src/live-drop.ts) garde sa place d’un pod à l’autre, et pendant la mise à jour de l’un d’eux. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { account, request } from '../../product/support.mjs';
import { holder, serve } from './pod-servers.mjs';
import { serviceBase, until } from './support.mjs';

const lost = 4006;
/** Une page se reconnecte comme la vraie ; `leave(code)` la ferme, `back(serveur)` la ramène. */
function page(board, person) {
  const tab = randomUUID();
  const seen = { shown: undefined, ended: 0, snapshot: undefined, server: undefined };
  seen.join = async server => {
    seen.server = server;
    seen.stopped = false;
    for (let tries = 0; !seen.stopped; tries++) {
      const socket = seen.socket = new WebSocket(`${seen.server.url.replace('http', 'ws')}/api/boards/${board}/live?presentationVeil=1&account=${person.id}&page=canevif&tab=${tab}`,
        { headers: { Cookie: person.cookie, Origin: seen.server.url } });
      socket.on('error', () => {});
      socket.on('message', raw => {
        const message = JSON.parse(raw);
        if (message.type === 'snapshot') seen.snapshot = message;
        if (message.type !== 'shared-presentation') return;
        seen.shown = message.presentation;
        if (!message.presentation) seen.ended++;
      });
      await new Promise(resolve => { socket.once('close', resolve); });
      if (!seen.stopped) await pause(150);
    }
  };
  seen.leave = async code => { seen.stopped = true; seen.snapshot = undefined; const { socket } = seen; socket.close(code); await until(() => socket.readyState === WebSocket.CLOSED); };
  seen.command = (type, fields) => seen.socket.send(JSON.stringify({ type, draftScope: seen.snapshot.draftScope, ...fields }));
  return seen;
}

async function meeting(t) {
  const base = await serviceBase(t);
  const servers = [await serve(t, base.address(), 'un'), await serve(t, base.address(), 'deux')];
  const [host, guest] = [await account(servers[0].url, 'Camille'), await account(servers[0].url, 'Noa')];
  const call = (path, body) => request(servers[0].url, path, { cookie: host.cookie, method: 'POST', body });
  const objects = ['Accueil', 'Suite'].map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: index * 500, y: 0, w: 420, h: 270 }));
  const board = (await call('/api/boards/import', { name: 'Séance', objects })).data.board.id;
  assert.equal((await call(`/api/boards/${board}/share`, { email: guest.email, role: 'editor' })).status, 200);
  const [lead, member] = [page(board, host), page(board, guest)];
  t.after(() => { for (const one of [lead, member]) { one.stopped = true; one.socket?.terminate(); } });
  // Le membre ouvre le tableau : le premier pod le tient, la page qui présente passe par l’autre.
  void member.join(servers[0]);
  await until(() => member.snapshot);
  void lead.join(servers[1]);
  await until(() => lead.snapshot);
  lead.command('shared-presentation-start');
  await until(() => member.shown && lead.shown?.canControl);
  return { base, servers, board, lead, member, id: member.shown.id };
}
async function goesOn({ lead, member, id }) {
  await until(() => lead.snapshot && lead.shown?.canControl, 20_000);
  assert.equal(lead.shown.id, id);
  assert.equal(member.ended, 0, 'le membre n’a vu aucune fin');
  const next = lead.shown.frameIds.find(frame => frame !== lead.shown.frameId);
  lead.command('shared-presentation-frame', { id, step: lead.shown.step, frameId: next });
  await until(() => member.shown?.id === id && member.shown.frameId === next, 20_000);
}

test('par un autre pod, une page coupée retrouve sa présentation ; elle est perdue si la page s’en va', { timeout: 90_000 }, async t => {
  const f = await meeting(t);
  await f.lead.leave(lost);
  await pause(2_000);
  assert.equal(f.member.ended, 0);
  void f.lead.join(f.servers[0]);
  await goesOn(f);
  await f.lead.leave(1000);
  await until(() => f.member.ended === 1, 5_000);
});

test('le pod de la présentation se met à jour pendant l’absence de la page : la présentation continue', { timeout: 90_000 }, async t => {
  const f = await meeting(t);
  assert.equal(await holder(f.base, f.board), 'un');
  await f.lead.leave(lost);
  f.member.server = f.servers[1];
  f.servers[0].child.kill('SIGTERM');
  await until(() => f.servers[0].child.exitCode !== null, 30_000);
  f.servers[0] = await serve(t, f.base.address(), 'trois');
  void f.lead.join(f.servers[0]);
  await goesOn(f);
});

test('sans retour, la place se libère au bout de trente secondes', { timeout: 90_000 }, async t => {
  const f = await meeting(t);
  await f.lead.leave(lost);
  await pause(26_000);
  assert.equal(f.member.ended, 0);
  await until(() => f.member.ended === 1, 12_000);
});
