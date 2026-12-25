/** Un seul pod : ce qui était en route avant un retrait s’arrête, page en direct et téléchargement (server/lasting-answers.mjs, live.mjs). */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import { test } from 'node:test';
import WebSocket from 'ws';
import { createCanevifServer } from '../../../server/index.mjs';
import { query, serviceBase, until } from './support.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('à un seul pod, une personne retirée ou déconnectée ne reçoit pas la suite d’un envoi', { timeout: 90_000 }, async t => {
  const base = await serviceBase(t);
  const app = createCanevifServer({ dbPath: base.address(), secureCookies: false, authRateLimit: false });
  t.after(() => app.close());
  await new Promise(resolve => { app.server.listen(0, '127.0.0.1', resolve); });
  const url = `http://127.0.0.1:${app.server.address().port}`;
  async function call(path, { method = 'GET', person, body } = {}) {
    const answer = await fetch(url + path, { method, headers: { Origin: url, ...person && { Cookie: person.cookie, 'X-Canevif-Account': person.id }, ...body && { 'Content-Type': 'application/json' } }, body: body && JSON.stringify(body) });
    return { status: answer.status, data: await answer.json().catch(() => undefined), cookie: answer.headers.get('set-cookie')?.split(';')[0] };
  }
  async function account(name) {
    const { data, cookie } = await call('/api/auth/register', { method: 'POST', body: { name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` } });
    return { ...data.user, cookie };
  }
  const owner = await account('Nour');
  const { data: { board } } = await call('/api/boards', { method: 'POST', person: owner, body: { name: 'Atelier' } });
  const open = person => {
    const page = new WebSocket(`${url.replace('http', 'ws')}/api/boards/${board.id}/live?accountId=${person.id}`, { headers: { Origin: url, Cookie: person.cookie } });
    t.after(() => page.terminate());
    page.on('error', () => {});
    page.seen = [];
    page.on('message', raw => page.seen.push(JSON.parse(raw).type));
    return page;
  };
  const host = open(owner);
  const { draftScope } = await new Promise(resolve => { host.on('message', raw => { const message = JSON.parse(raw); if (message.type === 'snapshot') resolve(message); }); });
  const id = randomUUID();
  host.send(JSON.stringify({ type: 'op', draftScope, op: { id: randomUUID(), kind: 'create', object: { id, type: 'sticky', x: 0, y: 0, w: 80, h: 60, text: 'x'.repeat(5000) } } }));
  await until(async () => (await query(base.name, 'SELECT 1 FROM board_objects WHERE id = $1', [id])).length);
  const columns = (await query(base.name, "SELECT column_name AS name FROM information_schema.columns WHERE table_name = 'board_objects' AND table_schema = current_schema()")).map(({ name }) => `"${name}"`);
  const copied = columns.map(name => name === '"id"' ? 'n.id' : name === '"payload"' ? 'replace(o.payload, o.id, n.id)' : `o.${name}`);
  await query(base.name, `INSERT INTO board_objects (${columns}) SELECT ${copied} FROM board_objects o, (SELECT gen_random_uuid()::text AS id FROM generate_series(1, 4000)) n WHERE o.id = $1`, [id]);

  const slow = person => new Promise((resolve, reject) => { get(`${url}/api/boards/${board.id}`, { headers: { Cookie: person.cookie } }, resolve).once('error', reject); });
  const rest = async response => { try { for await (const chunk of response) void chunk; return 'entière'; } catch { return 'coupée'; } };
  for (const [name, withdraw, after] of [
    ['déconnexion', guest => call('/api/auth/logout', { method: 'POST', person: guest, body: {} }), 401],
    ['retrait du tableau', guest => call(`/api/boards/${board.id}/share?member=${guest.id}`, { method: 'DELETE', person: owner }), 404],
  ]) await t.test(name, async () => {
    const guest = await account('Luc');
    await query(base.name, "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'viewer')", [board.id, guest.id]);
    const stuck = async leaving => {
      const page = open(guest);
      await new Promise(resolve => page.once('open', () => { page.pause(); resolve(); }));
      await pause(300);
      if (leaving) page.close(1000);
      return page;
    };
    const [page, leaving] = [await stuck(false), await stuck(true)];
    const [cut, kept] = [await slow(guest), await slow(owner)];
    assert.ok((await withdraw(guest)).status < 300);
    await pause(2500);
    page.resume();
    leaving.resume();
    await until(() => page.readyState === WebSocket.CLOSED && leaving.readyState === WebSocket.CLOSED);
    assert.deepEqual([page.seen, leaving.seen], [[], []]);
    assert.deepEqual([await rest(cut), await rest(kept)], ['coupée', 'entière']);
    // La page demande alors ce qu’elle peut ouvrir (App.tsx, code 1006), et apprend pourquoi.
    assert.equal((await call(`/api/boards/${board.id}`, { person: guest })).status, after);
    assert.equal(host.readyState, WebSocket.OPEN);
  });
});
