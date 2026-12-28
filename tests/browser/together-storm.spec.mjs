/**
 * Plusieurs pages réelles sur le même tableau, chacune avec un réseau malmené, sur plusieurs pods qui se figent, meurent et reviennent.
 * À la fin : mêmes objets partout, chaque écriture confirmée enregistrée une fois, rien d’effacé par quelqu’un qui ne l’a pas voulu. Un retour en arrière à l’écran se compte dans les remarques, sans faire échouer.
 *   STORM_SEEDS="1 2 3" STORM_TURNS=60 STORM_PODS=2 STORM_MEMBERS=2 STORM_VISITORS=1 STORM_ACCIDENTS=1 scripts/agent/browser-suite.sh together-storm
 * STORM_AUTRE=<dossier> : un pod sur deux est celui d’une autre version, installée et construite là ; ses pages viennent avec lui.
 */
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { certificates, cluster, dice, network, pageProbe, pause, query } from './storm-support.mjs';
import { root } from '../postgres/service/support.mjs';
import { judge, storm } from './storm-play.mjs';

const number = (name, fallback) => Number(process.env[name] ?? fallback);
const seeds = (process.env.STORM_SEEDS ?? '1').split(/\s+/u).map(Number);
test.skip(!certificates || !process.env.CANEVIF_TEST_POSTGRES, 'Demande les certificats et le PostgreSQL jetables de scripts/agent/browser-suite.sh.');

// Le banc se sert de ce que seul Chromium offre : un réseau par page, et l’onglet endormi. Les défauts trouvés ont chacun leur essai, sous les trois moteurs.
test.skip(({ browserName }) => browserName !== 'chromium', 'Un relais par page et l’onglet endormi demandent Chromium.');

for (const seed of seeds) test(`graine ${seed} : tout le monde finit avec le même tableau, sans perte et sans double`, async ({ browser }) => {
  const turns = number('STORM_TURNS', 12), pods = number('STORM_PODS', 2), members = number('STORM_MEMBERS', 2), visitors = number('STORM_VISITORS', 1);
  test.setTimeout(240_000 + turns * 12_000);
  const undo = [];
  const t = { after: work => undo.unshift(work) };
  try {
    const server = await cluster(t, pods, {}, process.env.STORM_AUTRE ? [root, process.env.STORM_AUTRE] : undefined);
    const people = [];
    async function open(name, visitor) {
      const line = await network(t, server.pods, people.length % pods);
      const context = await browser.newContext({ baseURL: server.origin, ignoreHTTPSErrors: true, proxy: line.proxy, viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
      t.after(() => context.close());
      context.setDefaultTimeout(8000);
      await context.addInitScript(pageProbe);
      const page = await context.newPage();
      const person = { name, visitor, line, context, page };
      people.push(person);
      return person;
    }
    const names = ['Anne', 'Bruno', 'Chloé', 'Denis'];
    for (let index = 0; index < members; index++) {
      const person = await open(names[index], false);
      // Une session ouverte par la version d’avant n’est pas reprise par la suivante, en HTTPS : tout le monde s’inscrit sur le premier pod.
      const { home } = person.line;
      person.line.home = 0;
      person.email = await registerByApi(person.page, person.name);
      person.id = (await (await person.page.request.get('/api/auth/me')).json()).user.id;
      person.line.cut();
      person.line.home = home;
    }
    const [owner] = people;
    const objects = Array.from({ length: 6 }, (_, index) => ({ id: randomUUID(), type: 'sticky', x: -420 + index % 3 * 300, y: -200 + Math.floor(index / 3) * 220, w: 130, h: 130, color: '#fff1a5', text: `§n${index}` }));
    const created = await owner.page.request.post('/api/boards/import', { data: { name: `Tempête ${seed}`, objects } });
    expect(created.status(), await created.text()).toBe(201);
    const { board: { id: board } } = await created.json();
    const path = `/api/boards/${board}`;
    expect((await owner.page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    // À une adresse publique, un membre arrive par une invitation.
    const post = async (person, address, data) => {
      const response = await person.page.request.post(address, { headers: { 'X-Canevif-Account': person.id, Origin: server.origin }, data });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    for (const person of people.slice(1)) await post(person, '/api/invites/redeem', { token: (await post(owner, `${path}/invite`, { role: 'editor' })).token });
    for (let index = 0; index < visitors; index++) await open(['Vera', 'Wim'][index], true);
    if (visitors) {
      const { token } = await post(owner, `${path}/visitor-link`, { durationHours: 24, role: 'contribute' });
      for (const person of people) if (person.visitor) person.address = `/visiteur#visiteur=${token}`;
    }
    const result = await storm({ people, server, board, seed, turns, accidents: number('STORM_ACCIDENTS', 1), random: dice, pause });
    const history = await query(server.base.name, `SELECT revision::int, user_id, operation_id, payload FROM board_operations WHERE board_id = $1
      UNION ALL SELECT revision::int, 'visiteur', operation_id, payload FROM board_visitor_operations WHERE board_id = $1 ORDER BY revision`, [board]);
    const stored = await query(server.base.name, 'SELECT id, payload FROM board_objects WHERE board_id = $1 AND deleted = 0', [board]);
    const verdict = judge({ people, result, history, stored, initial: objects });
    if (process.env.STORM_REPORT) writeFileSync(`${process.env.STORM_REPORT}/${seed}.json`, JSON.stringify({ ...verdict, journal: result.journal, history, stored, logs: result.logs, said: result.said, frames: result.frames, pods: server.pods.map(({ said }) => said) }, null, 1));
    console.log(`graine ${seed} : ${verdict.summary}`);
    expect(verdict.problems).toEqual([]);
  } finally { for (const work of undo) await Promise.resolve().then(work).catch(() => {}); }
});

test('au réseau lent, sans coupure, une page s’ouvre et passe « En direct »', async ({ browser }) => {
  test.setTimeout(120_000);
  const undo = [];
  const t = { after: work => undo.unshift(work) };
  try {
    const server = await cluster(t, 1);
    const line = await network(t, server.pods, 0);
    const context = await browser.newContext({ baseURL: server.origin, ignoreHTTPSErrors: true, proxy: line.proxy });
    t.after(() => context.close());
    const page = await context.newPage();
    await registerByApi(page, 'Anne Lente');
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Lent', objects: [] } })).json();
    // Beaucoup de paquets de même échéance : dans le désordre, ils cassaient la liaison chiffrée au lieu de la ralentir.
    line.delay = () => 150;
    await page.goto(`/?board=${board.id}`, { timeout: 90_000 });
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 60_000 });
  } finally { for (const work of undo) await Promise.resolve().then(work).catch(() => {}); }
});
