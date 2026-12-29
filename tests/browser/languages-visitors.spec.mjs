import { sealedName } from '../../server/former-name.mjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { button, french, reads, shoot } from './languages-support.mjs';
import { installation } from './ai-installation.mjs';
import { enterVisit, visitorBoard, visitorCertificates, visitorTool } from './visitor-board.mjs';

test.use({ trace: 'off', screenshot: 'off', actionTimeout: 8000 });
const own = ['Roadmap', 'Ideas', 'Lou Atelier', 'Ana', 'Français'];
const note = (text, x, y = 60) => ({ id: randomUUID(), type: 'sticky', x, y, w: 150, h: 110, text });

for (const width of [1440, 390]) test.describe(`${width} px`, () => {
  const viewport = { width, height: width === 390 ? 844 : 900 };

  test('a visitor picks English on the entry page, keeps the link and the name, and works in English', async ({ browser }) => {
    test.setTimeout(90_000);
    test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    const first = note('Alpha', -150);
    const board = await visitorBoard(browser, { name: 'Roadmap', viewport, objects: [first, note('Beta', 20)] });
    try {
      const guest = await board.open();
      const { address } = await board.link();
      // Pendant la vérification du compte, changer de langue garde aussi le lien.
      // Installé assez tôt sous WebKit chargé, le service worker répondrait sans passer par la retenue ci-dessous.
      const early = await board.open({ serviceWorkers: 'block' });
      let release;
      const held = new Promise(resolve => { release = resolve; });
      await early.route('**/api/auth/me', async route => { await held; await route.continue().catch(() => {}); });
      await early.goto(`${address}&tableau=${board.boardId}`);
      await expect(early.getByRole('heading', { name: 'Ouverture du tableau', exact: true })).toBeVisible();
      await early.getByRole('combobox', { name: 'Langue (Language)', exact: true }).selectOption({ label: 'English' });
      await expect(early.locator('html')).toHaveAttribute('lang', 'en');
      release();
      await expect(button(early, 'Enter as a visitor')).toBeVisible();
      expect(new URL(early.url()).hash).toBe('');
      await early.close();

      await guest.goto(address);
      await expect(guest.locator('html')).toHaveAttribute('lang', 'fr');
      await guest.getByLabel('Votre nom (facultatif)').fill('Ana');
      await guest.getByRole('combobox', { name: 'Langue (Language)', exact: true }).selectOption({ label: 'English' });
      await expect(guest.getByRole('heading', { name: 'Open a shared board', exact: true })).toBeVisible();
      await expect(guest.locator('html')).toHaveAttribute('lang', 'en');
      expect(new URL(guest.url()).hash).toBe('');
      await expect(guest.getByLabel('Your name (optional)')).toHaveValue('Ana');
      await guest.getByLabel('Your name (optional)').fill('');
      await expect(guest.getByLabel('Your name (optional)')).toHaveAttribute('placeholder', /^Visiting /u);
      await reads(guest, own);
      await shoot(guest, 'visiteur-entree');
      await button(guest, 'Enter as a visitor').click();
      await expect(guest.getByTestId('board-canvas')).toBeVisible();
      await expect(guest.locator('#connection-status')).toContainText('Live');
      await reads(guest, own);
      await shoot(guest, 'visiteur-tableau');

      const canvas = guest.getByTestId('board-canvas');
      const seen = async (name, scope = guest.locator('body')) => { await reads(guest, own, scope); await shoot(guest, `visiteur-${name}`); };
      await canvas.press('?');
      const shortcuts = guest.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true });
      await expect(shortcuts).toBeVisible();
      await seen('raccourcis', shortcuts);
      await guest.keyboard.press('Escape');
      const visit = guest.getByRole('button', { name: /^Your visit: Visiting /u });
      await visit.click();
      await seen('visite');
      await guest.getByRole('menuitem', { name: 'Change name', exact: true }).click();
      await seen('nom', guest.getByRole('dialog'));
      await guest.keyboard.press('Escape');
      await button(guest, 'Board options').click();
      await seen('options');
      await guest.keyboard.press('Escape');
      for (const tool of ['sticky', 'shapes', 'tables', 'more']) {
        const opener = visitorTool(guest, tool);
        if (!await opener.count()) continue;
        await opener.click();
        await seen(`outil-${tool}`);
        await guest.keyboard.press('Escape');
      }
    } finally { await board.close(); }
  });

  test('a language change that fails to reload never leaves the link or the code in the address', async ({ browser }) => {
    test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    process.env.CANEVIF_ACTIVITY_AUDIENCE = '1';
    const board = await visitorBoard(browser, { name: 'Roadmap', viewport, objects: [note('Alpha', -150)] }).finally(() => { delete process.env.CANEVIF_ACTIVITY_AUDIENCE; });
    try {
      const { address } = await board.link();
      const guest = await board.open();
      const chooser = () => guest.getByRole('combobox', { name: 'Langue (Language)', exact: true });
      for (const [path, open] of [['/visiteur', `${address}&tableau=${board.boardId}`], ['/participer', '/participer#code=ABCDE23456']]) {
        await guest.context().clearCookies({ name: 'canevif_language' });
        await guest.goto(open);
        await expect(chooser()).toBeVisible();
        if (path === '/visiteur') await expect(button(guest, 'Entrer en visiteur')).toBeVisible();
        // Une réponse vide : le navigateur reste sur la page, comme après un rechargement manqué.
        const failing = url => url.pathname === path;
        let asked = 0;
        await guest.route(failing, route => { asked++; return route.fulfill({ status: 204 }); });
        await chooser().selectOption({ label: 'English' });
        await expect.poll(() => asked).toBe(1);
        expect(await guest.evaluate(() => location.href)).toBe(`${board.origin}${path}`);
        await guest.unroute(failing);
        // Rechargée à la main, la page garde ce qu’elle avait, une seule fois.
        await guest.reload();
        await expect(guest.locator('html')).toHaveAttribute('lang', 'en');
        if (path === '/visiteur') await expect(button(guest, 'Enter as a visitor')).toBeVisible();
        else await expect(guest.getByLabel('Participation code')).toHaveValue(/ABCDE.?23456/u);
        expect(await guest.evaluate(() => [location.hash, JSON.stringify(history.state).includes('visiteur='), JSON.stringify(history.state).includes('code=')])).toEqual(['', false, false]);
      }
    } finally { await board.close(); }
  });

  test('the menus, dialogs and people of a visit read in English, and each reads passing names in their language', async ({ browser }) => {
    test.setTimeout(90_000);
    test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    const board = await visitorBoard(browser, { name: 'Roadmap', viewport, objects: [note('Alpha', -150), note('Beta', 20)] });
    try {
      const { address } = await board.link({ noteComments: true });
      const [guest, other] = [await board.open(), await board.open()];
      await guest.context().addCookies([{ name: 'canevif_language', value: 'en', url: board.origin }]);
      await guest.goto(address);
      await button(guest, 'Enter as a visitor').click();
      await expect(guest.locator('#connection-status')).toContainText('Live');
      await enterVisit(other, address);
      const seen = async (name, scope = guest.locator('body')) => { await reads(guest, own, scope); await shoot(guest, `visiteur-${name}`); };
      const people = async (page, open, item, menu) => {
        if (width === 390) { await page.getByRole('button', { name: menu }).click(); await page.getByRole('menuitem', { name: item, exact: true }).click(); }
        else await button(page, open).click();
      };
      await people(guest, 'People', 'People', /^Your visit: /u);
      await expect(guest.getByText(/^Visiting /u).nth(1)).toBeVisible();
      await seen('personnes');
      await people(other, 'Personnes', 'Personnes', /^Votre visite : /u);
      await expect(other.getByText(/ de passage/u).nth(1)).toBeVisible();
      expect(await other.getByText(/^Visiting /u).count()).toBe(0);
      await guest.keyboard.press('Escape');

      const canvas = guest.getByTestId('board-canvas');
      await canvas.focus();
      const { width: across, height: down } = await canvas.boundingBox();
      await canvas.click({ button: 'right', position: { x: across / 2 - 75, y: down / 2 + 110 } });
      await expect(guest.getByRole('menu', { name: 'Selection actions', exact: true })).toBeVisible();
      await seen('menu-objet', guest.getByRole('menu'));
      await guest.getByRole('menuitem', { name: 'Connect to another object', exact: true }).click();
      await seen('relier', guest.getByRole('dialog'));
      await guest.keyboard.press('Escape');
      await canvas.click({ button: 'right', position: { x: across / 2 - 75, y: down / 2 + 110 } });
      await guest.getByRole('menuitem', { name: 'Comment on the sticky note', exact: true }).click();
      const thread = guest.getByRole('dialog').or(guest.getByRole('complementary')).last();
      await expect(guest.getByRole('textbox', { name: 'Your comment', exact: true })).toBeVisible();
      await guest.getByRole('textbox', { name: 'Your comment', exact: true }).fill('Alpha');
      await button(guest, 'Post').click();
      await expect(guest.getByText(/^Visitor [0-9a-f]{12}$/u)).toBeVisible();
      await seen('commentaires', thread);
    } finally { await board.close(); }
  });

  test('the assistant reads in English from the request to the answer, and asks for the reader’s language', async ({ browser }) => {
    test.setTimeout(90_000);
    const replies = { groupes: { groupes: [{ titre: 'Positif', n: [1] }, { titre: 'Négatif', n: [2, 3] }] }, idees: { idees: ['One', 'Two', 'Three'] },
      synthese: { synthese: [{ texte: 'Two points', n: [1] }], decisions: [], actions: [{ texte: 'Call Beta', n: [] }] },
      textes: { textes: [{ n: 1, texte: 'Alpha!' }, { n: 2, texte: 'Beta!' }] }, titres: { titres: ['Alpha and Beta', 'Two points'] } };
    const answer = body => {
      const [, { content }] = body.messages;
      const asked = Object.keys(replies).find(key => content.includes(`{"${key}":`));
      return asked ? JSON.stringify(replies[asked]) : content.includes('Réponds à cette question') ? 'Price matters [1].' : 'Two points.\n- Price [1]\n- Delivery [2]';
    };
    await installation(browser, { answer, viewport, env: { CANEVIF_AI_LABEL: 'House helper' } }, async ({ page, llm, url }) => {
      const mine = [...own, 'Camille Martin'];
      const panel = page.getByRole('complementary', { name: 'AI', exact: true });
      const seen = async name => { await reads(page, mine, panel); await shoot(page, `ia-${name}`); };
      const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Roadmap', objects: [note('Alpha', -200), note('Beta', 0), note('Gamma', 200)] } })).json();
      await page.context().addCookies([{ name: 'canevif_language', value: 'en', url }]);
      await page.goto(`/?board=${board.id}`);
      await expect(page.locator('#connection-status')).toContainText('Live');
      const open = async choice => {
        if (width === 390) await button(page, 'More tools').click();
        await button(page, 'AI assistant').click();
        await panel.getByRole('radio', { name: choice, exact: true }).click();
      };
      for (const [choice, own] of [['Ideas on sticky notes', 'ideas'], ['Mind map'], ['Diagram'], ['Org chart'], ['Table'], ['Report'], ['Question']]) {
        await open(choice);
        await expect(panel).toContainText('House helper');
        await seen(own ?? choice);
        await button(panel, 'Close the panel').or(panel.getByRole('button', { name: /^Close/u })).first().click();
      }
      await open('Ideas on sticky notes');
      await panel.getByRole('textbox', { name: 'Your request' }).fill('SWOT');
      await button(panel, 'Suggest').click();
      await expect(button(panel, 'Add 3 sticky notes')).toBeVisible();
      await seen('idees-proposees');
      expect(llm.calls.at(-1).body.messages[0].content).toContain('écris en anglais');
      await button(panel, 'Discard').click();
      await open('Report');
      await button(panel, 'Write the report').click();
      await expect(panel.getByRole('textbox', { name: 'Decisions, editable' })).toBeVisible();
      await seen('rapport-propose');
      await button(panel, 'Discard').click();
      await open('Question');
      await panel.getByRole('textbox', { name: 'Your question' }).fill('What about the price?');
      await button(panel, 'Ask').click();
      await expect(panel.getByText('Price matters')).toBeVisible();
      await seen('reponse');
      await panel.getByRole('button', { name: /^Close/u }).first().click();

      const ask = async feature => {
        await page.getByTestId('board-canvas').focus();
        await page.keyboard.press('ControlOrMeta+a');
        await button(page, 'Ask AI').click();
        const menu = page.getByRole('menu').last();
        await reads(page, mine, menu);
        await page.getByRole('menuitem', { name: feature, exact: true }).click();
      };
      await ask('Summarize');
      await seen('avis');
      await button(panel, 'Send').click();
      for (const [feature, done] of [['Summarize', 'Shorter'], ['Group by tone', 'Group on the board'], ['Suggest a title', 'Discard'], ['Fix spelling', 'Change nothing']]) {
        if (feature !== 'Summarize') await ask(feature);
        await expect(button(panel, done)).toBeVisible();
        await seen(feature);
        if (feature === 'Group by tone') await expect(panel.getByText('Positive', { exact: true }).first()).toBeVisible();
        await panel.getByRole('button', { name: /^Close/u }).first().click();
      }
      await ask('Translate…');
      await seen('traduire');
    });
  });

  test('taking part without an account and an embedded board read in English', async ({ browser }) => {
    test.setTimeout(90_000);
    test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    const settings = { CANEVIF_ACTIVITY_AUDIENCE: '1', CANEVIF_VERSION_EMBEDS: '1' };
    Object.assign(process.env, settings);
    const board = await visitorBoard(browser, { name: 'Roadmap', viewport, objects: [{ id: randomUUID(), type: 'frame', x: -200, y: -100, w: 400, h: 300, text: 'Ideas' }] })
      .finally(() => { for (const name of Object.keys(settings)) delete process.env[name]; });
    let server;
    try {
      const { owner, headers, boardPath, origin } = board;
      const post = async (path, data) => { const response = await owner.request.post(`${boardPath}${path}`, { headers, data }); expect(response.ok(), await response.text()).toBe(true); return response.json(); };
      const activityId = randomUUID();
      await post('/activities', { action: 'start', id: activityId, kind: 'quiz', prompt: 'Best slot?', settings: { options: ['Morning', 'Noon'], correctOption: 1 } });
      const { code } = await post('/activities/audience', { activityId, lifetimeMinutes: 15 });
      const guest = await board.open();
      const mine = [...own, 'Best slot?'];
      await guest.goto(`/participer#code=${code}`);
      await guest.getByRole('combobox', { name: 'Langue (Language)', exact: true }).selectOption({ label: 'English' });
      await expect(guest.getByRole('heading', { name: 'Join without an account', exact: true })).toBeVisible();
      expect(new URL(guest.url()).hash).toBe('');
      expect((await guest.getByLabel('Participation code').inputValue()).replace(/\W/gu, '')).toBe(code.replace(/\W/gu, ''));
      await reads(guest, mine);
      await shoot(guest, 'participation-entree');
      await guest.getByLabel('Participation code').fill('AB');
      await button(guest, 'Join the activity').click();
      await expect(guest.getByRole('alert')).toHaveText('Enter the 10 characters of the participation code.');
      await guest.getByLabel('Participation code').fill(code);
      await button(guest, 'Join the activity').click();
      await expect(guest.getByText('Best slot?')).toBeVisible();
      await reads(guest, mine);
      await shoot(guest, 'participation');

      const { version } = await post('/versions', { name: 'First' });
      const token = randomBytes(32).toString('base64url');
      const digest = createHash('sha256').update(`${sealedName}-version-embed\0`).update(token).digest('hex');
      // Un autre port du même hôte : pour le navigateur, le même site, donc le même choix de langue.
      let shown = '';
      const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(visitorCertificates, file))));
      server = createServer({ key, cert }, (_request, response) => response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        .end(`<!doctype html><title>Partner</title><body style="margin:0"><iframe src="${shown}" width="100%" height="480" style="border:0" sandbox="allow-scripts allow-same-origin"></iframe>`));
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const partner = `https://127.0.0.1:${server.address().port}`;
      const { embed } = await post('/version-embed', { id: randomUUID(), versionId: version.id, parentOrigin: partner, days: 1, digest });
      shown = `${origin}/embed/${embed.id}#publication=${token}`;
      await guest.goto(partner);
      const frame = guest.frameLocator('iframe');
      await expect(frame.getByRole('button', { name: 'Overview', exact: true })).toBeVisible();
      await expect(frame.locator('html')).toHaveAttribute('lang', 'en');
      expect.soft(await french(frame.locator('body'), mine)).toEqual([]);
      await shoot(guest, 'integre');
      // Un cadre isolé refuse la lecture des cookies : la publication s’ouvre quand même, en français.
      const closed = await board.open();
      await closed.addInitScript(() => Object.defineProperty(document, 'cookie', { get() { throw new DOMException('refused', 'SecurityError'); } }));
      await closed.goto(partner);
      await expect(closed.frameLocator('iframe').getByRole('button', { name: 'Vue d’ensemble', exact: true })).toBeVisible();
      await closed.close();
      shown = `${origin}/embed/${embed.id}`;
      await guest.goto(`${partner}/?closed`);
      await expect(frame.getByRole('alert')).toHaveText('This published board is no longer available.');
    } finally { server?.closeAllConnections(); server?.close(); await board.close(); }
  });
});
