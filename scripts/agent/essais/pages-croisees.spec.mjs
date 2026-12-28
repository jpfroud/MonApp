/**
 * Une page d’une version face au serveur de l’autre : même adresse, même base, HTTPS. Puis deux pods de versions différentes. À la main :
 *   STORM_AUTRE=<version d’avant, installée et construite> STORM_REPORT=<captures> CANEVIF_TEST_DIR=scripts/agent/essais scripts/agent/browser-suite.sh pages-croisees
 */
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from '../../../tests/browser/support.mjs';
import { root } from '../../../tests/postgres/service/support.mjs';
import { cluster, network, pageProbe, query } from '../../../tests/browser/storm-support.mjs';
const former = process.env.STORM_AUTRE;
const shots = process.env.STORM_REPORT;
for (const [label, from, to] of [['page d’avant, serveur neuf', former, root], ['page neuve, serveur d’avant', root, former]]) for (const secure of [true, false]) {
  test(`${label}, ${secure ? 'HTTPS' : 'session reprise'}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const undo = []; const t = { after: work => undo.unshift(work) };
    const told = (...lines) => console.log(`[${label} ${secure ? 'https' : 'reprise'}]`, ...lines);
    try {
      const server = await cluster(t, 1, {}, [from]);
      const people = [];
      for (const name of ['Anne', 'Bruno']) {
        const line = await network(t, server.pods, 0);
        const context = await browser.newContext({ baseURL: server.origin, ignoreHTTPSErrors: true, proxy: line.proxy, viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
        t.after(() => context.close()); context.setDefaultTimeout(15_000);
        await context.addInitScript(pageProbe);
        const page = await context.newPage();
        const [email, password] = [`${randomUUID()}@example.test`, `Qa-${randomUUID()}`];
        expect((await page.request.post('/api/auth/register', { data: { name, email, password } })).status()).toBe(201);
        const { user } = await (await page.request.get('/api/auth/me')).json();
        people.push({ email, password, name, line, context, page, id: user.id });
      }
      const [anne, bruno] = people;
      const post = async (person, address, data) => { const r = await person.page.request.post(address, { headers: { 'X-Canevif-Account': person.id, Origin: server.origin }, data }); expect(r.ok(), await r.text()).toBe(true); return r.json(); };
      const objects = ['Un', 'Deux', 'Trois', 'Quatre'].map((text, i) => ({ id: randomUUID(), type: 'sticky', x: -420 + i * 210, y: -100, w: 130, h: 130, color: '#fff1a5', text }));
      const { board: { id: board } } = await post(anne, '/api/boards/import', { name: 'Passage', objects });
      await anne.page.request.put(`/api/boards/${board}/start-view`, { data: { x: 0, y: 0, zoom: 1 }, headers: { Origin: server.origin } });
      await post(bruno, '/api/invites/redeem', { token: (await post(anne, `/api/boards/${board}/invite`, { role: 'editor' })).token });
      const status = page => page.locator('#connection-status');
      for (const { page } of people) { await page.goto(`/?board=${board}`); await expect(status(page)).toContainText('En direct'); }
      const at = async (page, { x, y, w, h }) => { const b = await page.getByTestId('board-canvas').boundingBox(); return [b.x + b.width / 2 + x + w / 2, b.y + b.height / 2 + y + h / 2]; };
      const drag = async (page, o, dy) => { const [x, y] = await at(page, o); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + dy, { steps: 6 }); await page.mouse.up(); };
      const stored = async () => new Map((await query(server.base.name, 'SELECT id, payload, deleted FROM board_objects WHERE board_id = $1', [board])).map(o => [o.id, { ...(typeof o.payload === 'string' ? JSON.parse(o.payload) : o.payload), deleted: o.deleted }]));
      // La fenêtre des séries s’ouvre une fois : son programme vient avant le changement de version.
      await bruno.page.getByRole('button', { name: 'Plus d’outils', exact: true }).click();
      await bruno.page.getByRole('button', { name: /^Post-it en série/u }).click();
      await expect(bruno.page.getByRole('textbox', { name: 'Une idée par ligne', exact: true })).toBeVisible();
      await bruno.page.keyboard.press('Escape');
      // Le serveur s’arrête. Anne travaille sans lui : déplacer, supprimer, écrire. Bruno n’a rien en attente.
      await server.stop(0, 'SIGTERM');
      await expect(status(anne.page)).not.toContainText('En direct');
      await drag(anne.page, objects[0], 160);
      const [x, y] = await at(anne.page, objects[1]);
      await anne.page.mouse.click(x, y); await anne.page.keyboard.press('Delete');
      const [x3, y3] = await at(anne.page, objects[2]);
      await anne.page.mouse.dblclick(x3, y3); await anne.page.keyboard.press('End'); await anne.page.keyboard.type(' hors ligne'); await anne.page.keyboard.press('Escape');
      await anne.page.waitForTimeout(500);
      if (!secure) for (const { context } of people) {
        // Comme après une nouvelle connexion : chacun a les deux témoins.
        const cookies = await context.cookies();
        const session = cookies.find(({ name }) => /canevif_session$/u.test(name));
        await context.addCookies(['canevif_session', '__Host-canevif_session'].map(name => ({ name, value: session.value, url: server.origin, httpOnly: true, secure: true, sameSite: session.sameSite })));
      }
      await server.start(0, to);
      await anne.page.waitForTimeout(8000);
      for (const { name, page } of people) { told(name, 'état', JSON.stringify(await status(page).textContent().catch(() => 'aucun')), 'écran', JSON.stringify((await page.locator('body').innerText()).slice(0, 220))); await page.screenshot({ path: `${shots}/${to === root ? 'aller' : 'retour'}-${secure ? 'https' : 'reprise'}-${name}.png` }); }
      if (secure) {
        // On se reconnecte dans la même page, comme une personne.
        const { page } = anne;
        const lost = page.getByRole('dialog', { name: /non ajouté/u });
        told('texte rendu', await lost.count());
        // De la 1.0.3 à la 1.0.4, HTTPS redemandait une connexion ; depuis, la session se reprend.
        const asked = await page.getByLabel('Adresse e-mail').isVisible();
        told('connexion redemandée', asked);
        if (asked) {
          await page.getByLabel('Adresse e-mail').fill(anne.email);
          await page.getByLabel('Mot de passe').fill(anne.password);
          await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
        }
        await expect(status(page)).toContainText('En direct', { timeout: 30_000 });
        await page.waitForTimeout(4000);
        const s2 = await stored();
        told('après reconnexion', s2.get(objects[0].id).y - objects[0].y, Boolean(s2.get(objects[1].id).deleted), s2.get(objects[2].id).text);
        await page.screenshot({ path: `${shots}/${to === root ? 'aller' : 'retour'}-reconnectee.png` });
        expect([s2.get(objects[0].id).y > objects[0].y + 100, Boolean(s2.get(objects[1].id).deleted), s2.get(objects[2].id).text]).toEqual([true, true, 'Trois hors ligne']);
        return;
      }
      await expect(status(anne.page)).toContainText('En direct', { timeout: 30_000 });
      await expect(status(bruno.page)).toContainText('En direct', { timeout: 30_000 });
      await expect.poll(async () => { const s = await stored(); return [s.get(objects[0].id).y > objects[0].y + 100, Boolean(s.get(objects[1].id).deleted), s.get(objects[2].id).text]; }, { timeout: 15_000 }).toEqual([true, true, 'Trois hors ligne']);
      // Le direct marche dans les deux sens.
      await drag(bruno.page, objects[3], 120);
      await expect.poll(async () => (await stored()).get(objects[3].id).y).toBeGreaterThan(objects[3].y + 80);
      await expect.poll(() => anne.page.evaluate(id => window.storm.objects().find(o => o.id === id).y, objects[3].id)).toBeGreaterThan(objects[3].y + 80);
      // Annuler chez Bruno, d’une version à l’autre.
      await bruno.page.keyboard.press('Control+z');
      await expect.poll(async () => (await stored()).get(objects[3].id).y).toBe(objects[3].y);
      // Une manche privée : une série collée part par lots, ou une par une.
      const round = await post(anne, `/api/boards/${board}/private-workshop`, { action: 'start', anonymous: true, allowOthersToClose: false });
      await expect(bruno.page.getByText(/mode privé/iu).first()).toBeVisible();
      await bruno.page.getByRole('button', { name: 'J’ai compris' }).click();
      const asked = []; bruno.page.on('response', async r => { if (r.url().endsWith('/private-workshop') && r.request().method() === 'POST') asked.push(`${r.request().postDataJSON().action} ${r.status()}`); });
      await bruno.page.getByRole('button', { name: 'Plus d’outils', exact: true }).click();
      await bruno.page.getByRole('button', { name: /^Post-it en série/u }).click();
      const dialog = bruno.page.getByRole('dialog', { name: 'Ajouter des post-it en série', exact: true });
      await dialog.getByRole('textbox', { name: 'Une idée par ligne', exact: true }).fill(Array.from({ length: 60 }, (_, i) => `Idée ${i + 1}`).join('\n'));
      await dialog.getByRole('button', { name: 'Créer les post-it', exact: true }).click();
      const notes = async () => (await (await bruno.page.request.get(`/api/boards/${board}/private-workshop`, { headers: { 'X-Canevif-Account': bruno.id } })).json()).notes?.length;
      await expect.poll(notes, { timeout: 40_000 }).toBe(60);
      told('notes privées', await notes(), JSON.stringify(Object.entries(Object.groupBy(asked, a => a)).map(([k, v]) => `${k} ×${v.length}`)));
      expect([...(await stored()).values()].filter(o => /^Idée/u.test(o.text)).length).toBe(0);
      await post(anne, `/api/boards/${board}/private-workshop`, { action: 'close', roundId: round.round.id });
      await expect.poll(async () => [...(await stored()).values()].filter(o => /^Idée/u.test(o.text)).length, { timeout: 30_000 }).toBe(60);
      await expect.poll(() => anne.page.evaluate(() => window.storm.objects().filter(o => /^Idée/u.test(o.text)).length), { timeout: 20_000 }).toBe(60);
      told('révélées et vues par l’autre');
    } finally { for (const work of undo) await Promise.resolve().then(work).catch(() => {}); }
  });
}
test('deux pods de versions différentes : une session d’avant entre dans un tableau tenu par le pod neuf', async ({ browser }) => {
  test.setTimeout(120_000);
  const undo = []; const t = { after: work => undo.unshift(work) };
  try {
    const server = await cluster(t, 2, {}, [root, former]);
    const people = [];
    for (const [index, name] of ['Neuve', 'Ancienne'].entries()) {
      const line = await network(t, server.pods, index);
      const context = await browser.newContext({ baseURL: server.origin, ignoreHTTPSErrors: true, proxy: line.proxy });
      t.after(() => context.close());
      const page = await context.newPage();
      await registerByApi(page, name);
      const { user } = await (await page.request.get('/api/auth/me')).json();
      people.push({ page, id: user.id });
    }
    const [neuve, ancienne] = people;
    const post = async (person, address, data) => { const r = await person.page.request.post(address, { headers: { 'X-Canevif-Account': person.id, Origin: server.origin }, data }); expect(r.ok(), await r.text()).toBe(true); return r.json(); };
    const { board: { id: board } } = await post(neuve, '/api/boards/import', { name: 'Mêlé', objects: [] });
    const { token } = await post(neuve, `/api/boards/${board}/invite`, { role: 'editor' });
    await neuve.page.goto(`/?board=${board}`);
    await expect(neuve.page.locator('#connection-status')).toContainText('En direct');
    await post(ancienne, '/api/invites/redeem', { token });
    await ancienne.page.goto(`/?board=${board}`);
    await expect(ancienne.page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  } finally { for (const work of undo) await Promise.resolve().then(work).catch(() => {}); }
});
