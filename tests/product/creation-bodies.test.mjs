/** Un envoi annoncé réserve de la mémoire pour tous : s’il n’arrive pas, sa place revient aux autres. */
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { test } from 'node:test';
import { transferPace } from '../../server/steady-transfers.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('des imports annoncés puis arrêtés ne ferment pas les imports des autres', { timeout: 40_000 }, async t => {
  const { path, close } = await temporaryDatabase();
  const app = await startServer(path, { transferPace: { ...transferPace, silentMs: 1_500 } });
  t.after(async () => { await app.close(); await close(); });
  const people = await Promise.all(['Ana', 'Ben', 'Chloé', 'Dina', 'Élie', 'Zoé'].map(name => account(app.url, name)));
  const zoe = people.pop();
  const objects = Array.from({ length: 1500 }, (_, n) => ({ id: `n${n}`, type: 'sticky', x: n, y: 0, w: 160, h: 160, text: 'Idée', color: '#fff2a8' }));
  const importing = () => request(app.url, '/api/boards/import', { method: 'POST', cookie: zoe.cookie, body: { name: 'Voisin', objects } });
  const stopped = people.flatMap(({ cookie }) => [1, 2].map(() => {
    const sent = httpRequest(`${app.url}/api/boards/import`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', 'Content-Length': 16 * 1024 * 1024 } });
    sent.on('error', () => {});
    sent.write('{');
    return new Promise(resolve => sent.once('close', resolve));
  }));
  while ((await importing()).status !== 429) await new Promise(resolve => setTimeout(resolve, 20));
  await Promise.all(stopped);
  assert.equal((await importing()).status, 201);
});
