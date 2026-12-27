/** Le fichier et la réponse se ferment ensemble. */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readlink, realpath, rm, writeFile } from 'node:fs/promises';
import { Agent, get } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startServer, temporaryDatabase } from './support.mjs';

test('le fichier et la réponse se ferment ensemble', { skip: process.platform !== 'linux' && 'lit /proc' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'canevif-static-')));
  await mkdir(join(root, 'assets'));
  // Plus que ce que tiennent les tampons de la connexion : l’envoi ne peut pas finir d’un trait.
  await writeFile(join(root, 'assets', 'app.js'), Buffer.alloc(32 * 1024 * 1024, 'a'));
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: root });
  t.after(async () => { await app.close(); await database.close(); await rm(root, { recursive: true, force: true }); });
  const open = async () => (await Promise.all((await readdir('/proc/self/fd')).map(fd => readlink(`/proc/self/fd/${fd}`).catch(() => '')))).filter(path => path.startsWith(root)).length;
  // Une demande par connexion, puis plusieurs à la suite sur la même : les réponses suivantes attendent leur tour.
  const ask = 'GET /assets/app.js HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n';
  for (const [connections, asked] of [[20, ask], [4, ask.repeat(8)]]) {
    let most = 0;
    await Promise.all(Array.from({ length: connections }, () => new Promise((resolve, reject) => {
      const socket = connect(new URL(app.url).port, '127.0.0.1', () => socket.write(asked));
      socket.once('data', async () => { most = Math.max(most, await open()); socket.destroy(); }).on('close', resolve).on('error', reject);
    })));
    assert.ok(most > 0, 'aucun fichier ouvert pendant l’envoi : l’essai ne prouverait rien');
    for (let turn = 0; await open() && turn < 100; turn++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(await open(), 0);
  }
  const whole = await fetch(`${app.url}/assets/app.js`);
  assert.equal((await whole.arrayBuffer()).byteLength, 32 * 1024 * 1024);
  // Deux envois complets sur une connexion gardée.
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  t.after(() => agent.destroy());
  for (let turn = 0; turn < 2; turn++) assert.equal(await new Promise((resolve, reject) => get(`${app.url}/assets/app.js`, { agent }, async response => {
    let length = 0;
    for await (const part of response) length += part.length;
    resolve(length);
  }).on('error', reject)), 32 * 1024 * 1024);
  // Aucune réponse ne reste comptée en cours : l’arrêt n’attend personne.
  agent.destroy();
  const began = performance.now();
  await app.drain();
  assert.ok(performance.now() - began < 5000);
});
