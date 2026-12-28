import { randomUUID } from 'node:crypto';
import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openBoardSearch, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const people = view => view.getByRole('complementary', { name: 'Personnes', exact: true });
const ownMenu = view => view.getByRole('menu', { name: 'Vos options de présence', exact: true });
const status = (view, text) => view.getByRole('status').filter({ hasText: text });
const zoom = view => view.locator('.zoom-percent');

test.use({ screenshot: 'off' });

async function expectAccessible(view) {
  const { violations } = await new AxeBuilder({ page: view }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
}

/** Vues que la page annonce au serveur, et vues qu’elle reçoit de la personne suivie, dans l’ordre. */
function watchViews(view) {
  const [own, guided] = [[], []];
  view.on('websocket', socket => {
    const listen = (event, type, list) => socket.on(event, ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === type) list.push(message.view);
    });
    listen('framesent', 'view', own);
    listen('framereceived', 'follow-view', guided);
  });
  return { own, guided };
}

const nearView = (expected, shown) => Boolean(expected && shown)
  && ['x', 'y', 'zoom'].every(key => Math.abs(expected[key] - shown[key]) < (key === 'zoom' ? .001 : 1));

/** Chaque page annonce sa vue un instant après l’avoir changée : les deux dernières annonces doivent se rejoindre. */
async function expectSameView(guide, held, reason) {
  await expect.poll(() => {
    const [expected, shown] = [guide.own.at(-1), held.own.at(-1)];
    return nearView(expected, shown) ? 'même vue' : JSON.stringify({ expected, shown });
  }, reason).toBe('même vue');
}

async function join(view, id) {
  await view.goto(`/?board=${id}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

/** Un tableau d’« Anne Pilote » ouvert par chaque personne invitée dans son propre contexte ; une personne `away` ne l’ouvre pas. */
async function openTogether({ page, browser, baseURL }, guests, { objects, reducedMotion = 'reduce', ...options } = {}) {
  const contexts = [];
  const close = () => Promise.all(contexts.map(context => context.close()));
  try {
    await registerByApi(page, 'Anne Pilote');
    const id = objects ? await importBoardByApi(page, objects) : await createBoardByApi(page, 'Atelier guidé');
    const views = [];
    for (const [name, role] of guests) {
      const context = await browser.newContext({ baseURL, reducedMotion, locale: 'fr-FR', ...options });
      contexts.push(context);
      const view = await context.newPage();
      await grantByApi(page, id, await registerByApi(view, name), role);
      views.push(view);
    }
    await page.emulateMedia({ reducedMotion });
    const cameras = [page, ...views].map(watchViews);
    for (const [index, view] of [page, ...views].entries()) if (guests[index - 1]?.[2] !== 'away') await join(view, id);
    return { id, views, contexts, cameras, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function importBoardByApi(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Atelier guidé', objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

async function boardObjects(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.ok()).toBe(true);
  return (await response.json()).objects;
}

async function chooseOwn(view, name, item, role = 'menuitem') {
  await button(view, `${name} (vous)`).click();
  await ownMenu(view).getByRole(role, { name: item, exact: true }).click();
  await expect(ownMenu(view)).toHaveCount(0);
}

test('le volet Personnes montre qui est là, le rôle de chacun et laisse le tableau utilisable', async ({ page, browser, baseURL, browserName }) => {
  const note = { id: randomUUID(), type: 'sticky', text: 'À garder', x: 0, y: 0, w: 200, h: 200 };
  const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor'], ['Zoé Absente', 'commenter']], { objects: [note] });
  try {
    const [emile] = room.views;
    await room.contexts[1].close();
    await expect(button(page, 'Zoé Absente')).toHaveCount(0);
    const trigger = button(page.getByRole('banner'), 'Personnes');
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-pressed', 'true');
    const panel = people(page);
    await expect(panel.getByRole('heading', { name: 'Personnes', exact: true }), 'le volet s’annonce à l’ouverture').toBeFocused();
    const [online, offline] = ['En ligne', 'Hors ligne'].map(name => panel.getByRole('region', { name, exact: true }));
    await expect(online.getByRole('listitem')).toHaveText([/Anne Pilote \(vous\)Propriétaire/u, /Émile RelecteurÉditeur/u]);
    await expect(offline.getByRole('listitem')).toHaveText([/Zoé AbsenteCommentateur/u]);
    await expect(panel).not.toContainText('@');

    const zoe = offline.getByRole('button', { name: /Zoé Absente/u });
    await zoe.click();
    await expect(zoe).toHaveAttribute('aria-expanded', 'true');
    await expect(offline).toContainText('Peut voir et commenter');
    await expect(button(offline, 'Suivre sa vue')).toHaveCount(0);
    await online.getByRole('button', { name: /Émile Relecteur/u }).click();
    await expect(zoe).toHaveAttribute('aria-expanded', 'false');
    await button(online, 'Suivre sa vue').click();
    await expect(status(page, 'Vous suivez Émile Relecteur')).toBeVisible();
    await expect(online.getByRole('button', { name: /Émile Relecteur/u })).toContainText('vous suivez sa vue');
    await expect(status(emile, 'Anne Pilote suit votre vue')).toBeVisible();
    await expect(button(emile, 'Garder les vues avec moi'), 'guider reste réservé à la personne qui anime').toHaveCount(0);
    if (browserName === 'chromium') await expectAccessible(page);
    await button(online, 'Arrêter de suivre').click();
    await expect(status(emile, 'suit votre vue')).toHaveCount(0);

    const canvas = page.getByTestId('board-canvas');
    await canvas.click({ position: { x: 300, y: 400 } });
    await expect(panel, 'un clic sur le tableau garde le volet').toBeVisible();
    await canvas.press('Control+a');
    const selected = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await expect(selected).toBeVisible();
    await online.getByRole('button', { name: /Émile Relecteur/u }).press('Delete');
    await online.getByRole('button', { name: /Émile Relecteur/u }).press('Backspace');
    await expect(selected, 'une touche frappée dans le volet ne supprime rien sur le tableau').toBeVisible();
    expect(await boardObjects(page, room.id)).toHaveLength(1);
    await canvas.press('Delete');
    await expect.poll(() => boardObjects(page, room.id)).toHaveLength(0);
    await online.getByRole('button', { name: /Émile Relecteur/u }).press('Control+z');
    await expect.poll(() => boardObjects(page, room.id), 'Annuler agit sur le tableau depuis le volet').toHaveLength(1);
    await button(online, 'Gérer les accès').click();
    await expect(page.getByRole('dialog', { name: /Partager/u })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeVisible();
    await trigger.click();
    await expect(panel).toHaveCount(0);
  } finally { await room.close(); }
});

test('proposer, rassembler, garder les vues puis les libérer', async ({ page, browser, baseURL, browserName }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor'], ['Lila Lectrice', 'viewer']]);
  try {
    const [emile, lila] = room.views;
    const [guide, , held] = room.cameras;
    await button(emile, 'Émile Relecteur (vous)').click();
    await expect(ownMenu(emile).getByRole('menuitem', { name: 'Rassembler les participants ici' })).toHaveCount(0);
    await expect(ownMenu(emile).getByRole('menuitemcheckbox', { name: /Masquer les curseurs/u })).toHaveCount(0);
    await ownMenu(emile).getByRole('menuitem', { name: 'Demander à être suivi', exact: true }).click();
    for (const view of [page, lila]) await expect(status(view, 'Émile Relecteur vous propose de suivre sa vue.')).toBeVisible();
    await button(page, 'Ignorer la proposition').click();
    await expect(status(page, 'vous propose de suivre')).toHaveCount(0);
    await button(lila, 'Suivre').click();
    await expect(status(emile, 'Lila Lectrice suit votre vue')).toBeVisible();
    await button(emile, 'Arrêter le suivi').click();
    await expect(status(lila, 'Vous suivez Émile Relecteur')).toHaveCount(0);
    await expect(status(lila, 'Émile Relecteur vous a rendu votre navigation.')).toBeVisible();
    await expect(status(emile, 'suit votre vue')).toHaveCount(0);

    await chooseOwn(page, 'Anne Pilote', 'Rassembler les participants ici');
    for (const view of [emile, lila]) await expect(status(view, 'Vous suivez Anne Pilote')).toBeVisible();
    await expect(status(page, 'Émile Relecteur et Lila Lectrice suivent votre vue')).toBeVisible();
    await button(page, 'Augmenter le zoom').click();
    await expect(zoom(page)).not.toHaveText('100 %');
    const [first] = await zoom(page).allInnerTexts();
    for (const view of [emile, lila]) await expect(zoom(view)).toHaveText(first);

    await button(page, 'Garder les vues avec moi').click();
    for (const view of [emile, lila]) await expect(status(view, 'Anne Pilote guide votre vue')).toBeVisible();
    if (browserName === 'chromium') for (const view of [page, lila]) await expectAccessible(view);
    const seen = await lila.evaluateHandle(() => {
      const label = document.querySelector('.zoom-percent');
      const values = [label.textContent];
      new MutationObserver(() => values.push(label.textContent)).observe(label, { childList: true, characterData: true, subtree: true });
      return values;
    });
    const canvas = lila.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    await expectSameView(guide, held);
    const announced = held.own.length;
    await lila.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await lila.keyboard.down('Control');
    await lila.mouse.wheel(0, -400);
    await lila.keyboard.up('Control');
    await button(lila, 'Réduire le zoom').click();
    for (const key of ['0', 'ArrowRight', 'Shift+ArrowDown', 'Escape']) await canvas.press(key);
    await lila.mouse.down({ button: 'middle' });
    await lila.mouse.move(box.x + box.width / 3, box.y + box.height / 2, { steps: 4 });
    await lila.mouse.up({ button: 'middle' });
    await button(lila, 'Anne Pilote').click();
    await expect(lila.getByRole('menu', { name: 'Options pour Anne Pilote' }).getByRole('menuitem', { name: 'Arrêter de suivre Anne Pilote', exact: true })).toBeDisabled();
    await lila.keyboard.press('Escape');
    await button(lila.getByRole('banner'), 'Personnes').click();
    await people(lila).getByRole('button', { name: /Anne Pilote/u }).click();
    await expect(button(people(lila), 'Arrêter de suivre'), 'le volet ne mène pas hors d’une vue guidée').toBeDisabled();
    await expect(people(lila)).toContainText('Anne Pilote guide votre vue.');
    await lila.keyboard.press('Escape');
    await expect(people(lila)).toHaveCount(0);
    await expectSameView(guide, held, 'aucun geste ne déplace une vue guidée');
    expect(held.own.slice(announced).filter(view => !nearView(guide.own.at(-1), view)), 'pas même le temps du geste').toEqual([]);
    await button(page, 'Augmenter le zoom').click();
    await expect(zoom(page)).not.toHaveText(first);
    const [second] = await zoom(page).allInnerTexts();
    await expect(zoom(lila)).toHaveText(second);
    expect([...new Set(await seen.jsonValue())], 'aucun geste ne change le zoom d’une vue guidée').toEqual([first, second]);
    await expect(status(lila, 'Anne Pilote guide votre vue')).toBeVisible();

    await button(page, 'Les libérer').click();
    await expect(status(lila, 'Vous suivez Anne Pilote')).toBeVisible();
    await button(lila, 'Réduire le zoom').click();
    await expect(status(lila, 'Vous suivez Anne Pilote'), 'naviguer arrête de suivre').toHaveCount(0);
    await expect(status(page, 'Émile Relecteur suit votre vue')).toBeVisible();

    await button(page, 'Garder les vues avec moi').click();
    await expect(status(emile, 'Anne Pilote guide votre vue')).toBeVisible();
    await button(page, 'Arrêter le suivi').click();
    await expect(status(emile, 'Anne Pilote vous a rendu votre navigation.')).toBeVisible();
    await button(emile, 'Anne Pilote').click();
    await expect(status(emile, 'Vous suivez Anne Pilote'), 'une retenue finie ne revient pas').toBeVisible();
    await button(page, 'Garder les vues avec moi').click();
    await expect(status(emile, 'Anne Pilote guide votre vue')).toBeVisible();
    // Une vue retenue se quitte, après un avertissement : au clavier par Échap, au doigt par son bouton.
    await emile.getByTestId('board-canvas').press('Escape');
    await expect(emile.getByText('Anne Pilote garde votre vue. Recommencez pour la quitter.', { exact: true })).toBeVisible();
    await expect(status(emile, 'Anne Pilote guide votre vue')).toBeVisible();
    await button(emile, 'Quitter').click();
    await expect(status(emile, 'Anne Pilote guide votre vue')).toHaveCount(0);
    await expect(status(page, 'suit votre vue')).toHaveCount(0);
  } finally { await room.close(); }
});

test('la personne qui anime masque les curseurs des autres, puis les rend', async ({ page, browser, baseURL }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor']]);
  try {
    const [emile] = room.views;
    const hidden = 'Masquer les curseurs des participants';
    const own = view => ownMenu(view).getByRole('menuitemcheckbox', { name: /^(Partager mon curseur|Curseur masqué)/u });
    await chooseOwn(page, 'Anne Pilote', hidden, 'menuitemcheckbox');
    await button(page, 'Anne Pilote (vous)').click();
    await expect(ownMenu(page).getByRole('menuitemcheckbox', { name: hidden, exact: true })).toBeChecked();
    await expect(own(page), 'son propre curseur reste partagé').toBeChecked();
    await page.keyboard.press('Escape');
    await button(emile, 'Émile Relecteur (vous)').click();
    await expect(own(emile)).toHaveAccessibleName('Curseur masqué par l’animation');
    await expect(own(emile)).toBeDisabled();
    await emile.keyboard.press('Escape');
    await chooseOwn(page, 'Anne Pilote', hidden, 'menuitemcheckbox');
    await button(emile, 'Émile Relecteur (vous)').click();
    await expect(own(emile)).toHaveAccessibleName('Partager mon curseur');
    await expect(own(emile)).toBeChecked();
  } finally { await room.close(); }
});

test('au survol, au clavier et au téléphone, chaque avatar mène aux mêmes options', async ({ page, browser, baseURL }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor'], ['Lila Lectrice', 'viewer']],
    { viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const [emile] = room.views;
    const avatar = button(page, 'Émile Relecteur');
    const options = page.getByRole('menu', { name: 'Options pour Émile Relecteur', exact: true });
    const canvas = page.getByTestId('board-canvas');
    await canvas.focus();
    await avatar.hover();
    await expect(options).toBeVisible();
    await expect(canvas, 'le survol ne prend pas le clavier').toBeFocused();
    await options.getByRole('menuitem', { name: 'Suivre Émile Relecteur', exact: true }).hover();
    await page.mouse.move(700, 300);
    await expect(options).toHaveCount(0);
    await avatar.click();
    await expect(status(page, 'Vous suivez Émile Relecteur')).toBeVisible();
    await page.mouse.move(700, 300);
    await canvas.focus();
    await avatar.hover();
    await expect(options).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(options, 'Échap ferme le menu ouvert au survol').toHaveCount(0);
    await expect(status(page, 'Vous suivez Émile Relecteur'), 'et seulement lui').toBeVisible();
    await button(page, 'Anne Pilote (vous)').hover();
    await ownMenu(page).getByRole('menuitem', { name: 'Réagir', exact: true }).click();
    await expect(page.getByRole('menu', { name: 'Réagir', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: 'Réagir', exact: true })).toHaveCount(0);
    await expect(ownMenu(page), 'le sous-menu rend le clavier au menu').toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ownMenu(page)).toHaveCount(0);
    await avatar.click({ button: 'right' });
    await options.getByRole('menuitem', { name: 'Amener Émile Relecteur ici', exact: true }).click();
    await expect(status(emile, 'Vous suivez Anne Pilote')).toBeVisible();

    const more = button(emile, '3 participants en ligne');
    await more.tap();
    const panel = people(emile);
    await panel.getByRole('button', { name: /Anne Pilote/u }).tap();
    await button(panel, 'Arrêter de suivre').tap();
    await expect(status(emile, 'Vous suivez Anne Pilote')).toHaveCount(0);
    await expect(panel, 'au téléphone, le volet rend la place au tableau').toHaveCount(0);
    const touches = await emile.evaluate(() => [...document.querySelectorAll('.board-presence button')].map(node => node.getBoundingClientRect().height));
    expect(Math.min(...touches)).toBeGreaterThanOrEqual(40);
    await more.tap();
    await button(panel, 'Demander à être suivi').tap();
    await expect(status(emile, 'Les participants peuvent maintenant choisir de suivre votre vue.')).toBeVisible();
    await expect(status(page, 'Émile Relecteur vous propose de suivre sa vue.')).toBeVisible();
    await room.contexts[0].close();
    await expect(status(page, 'vous propose de suivre'), 'une proposition part avec la personne').toHaveCount(0);
  } finally { await room.close(); }
});

test('une vue guidée s’arrête pendant un geste, puis rattrape la personne qui guide', async ({ page, browser, baseURL }) => {
  const block = { id: randomUUID(), type: 'rect', x: -1500, y: -1200, w: 3000, h: 2400, fill: '#bde9e1' };
  const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor']], { objects: [block], reducedMotion: 'no-preference' });
  try {
    const [emile] = room.views;
    const [guide, held] = room.cameras;
    await chooseOwn(page, 'Anne Pilote', 'Rassembler les participants ici');
    await expect(status(emile, 'Vous suivez Anne Pilote')).toBeVisible();
    await button(page, 'Garder les vues avec moi').click();
    await expect(status(emile, 'Anne Pilote guide votre vue')).toBeVisible();
    const box = await page.getByTestId('board-canvas').boundingBox();
    const middle = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(...middle);
    await emile.mouse.move(...middle);

    let moving = true;
    const movement = (async () => { for (let step = 0; moving; step++) await page.mouse.wheel(step % 20 < 10 ? 30 : -30, 0); })();
    try {
      for (let press = 0; press < 5; press++) {
        await emile.mouse.down();
        const mark = held.guided.length;
        await expect.poll(() => held.guided.length).toBeGreaterThan(mark + 1);
        await emile.mouse.up();
      }
    } finally { moving = false; await movement; }
    await expect(emile.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }), 'chaque clic a bien touché l’objet').toBeVisible();
    const [kept] = await boardObjects(page, room.id);
    expect({ x: kept.x, y: kept.y }, 'cliquer pendant que la vue bouge ne déplace rien').toEqual({ x: block.x, y: block.y });
    await expectSameView(guide, held);

    // Sans animation, un changement de zoom ne s’annonce qu’une fois : seul le relâchement peut le rattraper.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const [before] = await zoom(emile).allInnerTexts();
    await emile.mouse.down();
    const mark = held.guided.length;
    await button(page, 'Augmenter le zoom').click();
    await expect.poll(() => held.guided.length).toBeGreaterThan(mark);
    await expect(zoom(page)).not.toHaveText(before);
    await expect(zoom(emile), 'la vue attend la fin du geste').toHaveText(before);
    await emile.mouse.up();
    await expect(zoom(emile)).toHaveText(await zoom(page).innerText());
    await expectSameView(guide, held);
  } finally { await room.close(); }
});

test('une vue plus récente l’emporte sur celle qui attendait encore son tour', async ({ page, browser, baseURL }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Lila Lectrice', 'viewer']]);
  try {
    const [lila] = room.views;
    const [, held] = room.cameras;
    await lila.evaluate(() => {
      const { send } = WebSocket.prototype;
      WebSocket.prototype.send = function (wire) {
        if (window.fixtureSocket !== this) this.addEventListener('message', ({ data }) => { if (String(data).includes('"follow-view"')) window.fixtureView = JSON.parse(data); });
        window.fixtureSocket = this;
        return send.call(this, wire);
      };
    });
    await button(lila, 'Anne Pilote').click();
    await expect(status(lila, 'Vous suivez Anne Pilote')).toBeVisible();
    await expect.poll(() => lila.evaluate(() => Boolean(window.fixtureView))).toBe(true);
    // Deux vues dans la même image : la première attend encore que la page se redessine quand la seconde est déjà montrée.
    for (const [x, way] of [[300, 'message'], [600, 'pointerup']]) {
      await lila.evaluate(async ([x, way]) => {
        const { fixtureSocket: socket, fixtureView: { view, at, ...message } } = window;
        const receive = (x, more) => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ ...message, view: { ...view, x }, ...more }) }));
        const latest = () => receive(x, { at: Math.round(performance.now()) });
        if (way === 'message') { receive(x - 300); latest(); }
        else { window.dispatchEvent(new Event('pointerup')); requestAnimationFrame(latest); }
        for (let frame = 0; frame < 10; frame++) await new Promise(requestAnimationFrame);
      }, [x, way]);
      await lila.waitForTimeout(300); // La page annonce sa vue au plus tous les huitièmes de seconde : le retour en arrière se verrait ici.
      expect(held.own.at(-1), way).toMatchObject({ x, zoom: 1 });
    }
  } finally { await room.close(); }
});

test('qui arrive ou recharge pendant une retenue rejoint la vue guidée, sans pouvoir présenter ailleurs', async ({ page, browser, baseURL }) => {
  const zones = ['Accueil', 'Clôture'].map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: 700 * index, y: 0, w: 600, h: 400 }));
  const cut = view => view.evaluate(() => window.fixtureSocket.close());
  const room = await openTogether({ page, browser, baseURL }, [['Lila Lectrice', 'viewer'], ['Émile Relecteur', 'editor', 'away']], { objects: zones });
  try {
    const [lila, emile] = room.views;
    const guide = room.cameras[0];
    await chooseOwn(page, 'Anne Pilote', 'Rassembler les participants ici');
    await expect(status(lila, 'Vous suivez Anne Pilote')).toBeVisible();
    await button(page, 'Garder les vues avec moi').click();
    await button(page, 'Augmenter le zoom').click();
    await expectSameView(guide, room.cameras[1]);
    await emile.addInitScript(() => {
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (...args) { window.fixtureSocket = this; send.apply(this, args); };
    });
    await join(emile, room.id);
    await expect(status(emile, 'Anne Pilote guide votre vue')).toBeVisible();
    await expectSameView(guide, room.cameras[2]);
    await emile.reload();
    await expect(status(emile, 'Anne Pilote guide votre vue')).toBeVisible();
    await expectSameView(guide, room.cameras[2]);

    await button(emile, 'Présenter').click();
    await expect(status(emile, 'Anne Pilote guide votre vue.')).toHaveCount(1);
    await expect(emile.locator('.board-app.is-presenting')).toHaveCount(0);
    await expect(status(lila, 'Anne Pilote guide votre vue'), 'une personne guidée ne met pas fin à la retenue').toBeVisible();
    await expect(emile.locator('.board-app.is-presenting')).toHaveCount(0);

    await (await openBoardSearch(emile)).getByRole('searchbox').first().focus();
    await cut(emile);
    await expect(status(emile, 'Anne Pilote vous propose de suivre sa vue.'), 'une saisie en cours reçoit une proposition au retour de la connexion').toBeVisible();
    await button(emile, 'Suivre').click();
    await expect(status(emile, 'Vous pourrez vous déplacer quand les vues seront libérées.')).toBeVisible();
    // La barre s’élargit au retour d’Émile : le bouton est à sa place une fois son nom écrit.
    await expect(status(page, 'Émile Relecteur et Lila Lectrice suivent votre vue')).toBeVisible();
    await button(page, 'Les libérer').click();
    await expect(status(emile, 'Vous suivez Anne Pilote')).toBeVisible();
    await button(emile, 'Présenter').click();
    await expect(emile.locator('.board-app.is-presenting')).toHaveCount(1);
    await expect(status(page, 'Lila Lectrice suit votre vue'), 'présenter arrête de suivre').toBeVisible();
  } finally { await room.close(); }
});

test('à partir de huit personnes, le volet se parcourt par le nom', async ({ page, browser, baseURL }) => {
  const names = ['Zoé Marchand', 'Émile Relecteur', 'Lila Lectrice', 'Hugo Martin', 'Inès Moreau', 'Noé Bernard', 'Sami Petit'];
  const room = await openTogether({ page, browser, baseURL }, names.map(name => [name, 'viewer', 'away']));
  try {
    await button(page.getByRole('banner'), 'Personnes').click();
    const panel = people(page);
    const search = panel.getByRole('searchbox', { name: 'Rechercher une personne', exact: true });
    await expect(panel.getByRole('listitem')).toHaveCount(names.length + 1);
    await search.fill('zoe');
    await expect(panel.getByRole('listitem'), 'sans tenir compte des accents').toHaveText([/Zoé Marchand/u]);
    await search.press('Escape');
    await search.fill('personne ainsi');
    await expect(panel.getByRole('status'), 'Échap ne ferme pas une recherche en cours').toHaveText('Personne ne correspond à cette recherche.');
    await search.fill('');
    await search.press('Escape');
    await expect(panel).toHaveCount(0);
  } finally { await room.close(); }
});

test('un mode privé arrête les suivis, et le volet dit pourquoi', async ({ page, browser, baseURL }) => {
  const room = await openTogether({ page, browser, baseURL }, [['Lila Lectrice', 'viewer']]);
  try {
    const [lila] = room.views;
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const command = async (endpoint, data) => {
      const response = await page.request.post(`/api/boards/${room.id}/${endpoint}`, { headers: { 'X-Canevif-Account': user.id }, data });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    await chooseOwn(page, 'Anne Pilote', 'Rassembler les participants ici');
    await expect(status(lila, 'Vous suivez Anne Pilote')).toBeVisible();
    await button(page, 'Garder les vues avec moi').click();
    await expect(status(lila, 'Anne Pilote guide votre vue')).toBeVisible();

    const { round } = await command('private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false });
    await expect(status(lila, 'Anne Pilote guide votre vue'), 'chacun retrouve sa navigation').toHaveCount(0);
    await expect(status(page, 'suit votre vue')).toHaveCount(0);
    await button(page.getByRole('banner'), 'Personnes').click();
    const row = people(page).getByRole('region', { name: 'En ligne', exact: true });
    await row.getByRole('button', { name: /Lila Lectrice/u }).click();
    await expect(row).toContainText('Le suivi reprend à la fin du mode privé.');
    for (const name of ['Suivre sa vue', 'Amener ici']) await expect(button(row, name)).toBeDisabled();
    await expect(button(people(page), 'Rassembler tout le monde ici')).toBeDisabled();
    await command('private-workshop', { action: 'close', roundId: round.id });
    await expect(button(row, 'Amener ici')).toBeEnabled();
    await expect(row).not.toContainText('mode privé');
  } finally { await room.close(); }
});

for (const [size, viewport] of [['grand écran', { width: 1440, height: 900 }], ['téléphone', { width: 390, height: 844 }]]) {
  test(`son propre avatar rappelle le rôle, réunit les commandes de Mural et coupe les réactions pour soi, sur ${size}`, async ({ page, browser, baseURL }, testInfo) => {
    const room = await openTogether({ page, browser, baseURL }, [['Émile Relecteur', 'editor'], ['Zoé Lecture', 'commenter']]);
    try {
      const [emile, zoe] = room.views;
      // Un redimensionnement ferme les menus. La page annonce sa nouvelle taille avant de l’émettre, toujours avant l’image suivante.
      await page.setViewportSize(viewport);
      await page.waitForFunction(([width, height]) => innerWidth === width && innerHeight === height, [viewport.width, viewport.height]);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
      const own = button(page, 'Anne Pilote (vous)');
      await own.press('ArrowUp');
      const menu = ownMenu(page);
      await expect(menu).toContainText('Propriétaire · vous animez');
      expect(await menu.locator('button').evaluateAll(all => all.map(item => item.getAttribute('aria-label')))).toEqual([
        'Demander à être suivi', 'Rassembler les participants ici', 'Couper les réactions sur mon écran', 'Lancer des confettis', 'Partager mon curseur',
        'Afficher les curseurs', 'Masquer les curseurs des participants', 'Couper les réactions des participants', 'Réagir', 'Chat du curseur']);
      const box = await menu.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath('avatar.png') });

      const mute = menu.getByRole('menuitemcheckbox', { name: 'Couper les réactions sur mon écran', exact: true });
      await expect(mute).not.toBeChecked();
      await mute.press('Enter');
      await expect(menu).toHaveCount(0);
      await expect(own).toBeFocused();

      // Une réaction reçue ne paraît plus ici ; les autres la voient, et celles d’Anne partent toujours.
      const shown = (view, kind) => view.locator(`[data-reaction-kind="${kind}"]`).first();
      const react = async (view, name) => {
        await button(view, 'Réagir').click();
        await view.getByRole('button', { name, exact: true }).click();
        await view.keyboard.press('Escape');
      };
      await react(emile, 'Applaudir');
      await expect(shown(zoe, 'applaud')).toBeVisible();
      await expect(page.locator('[data-reaction-kind]')).toHaveCount(0);
      await react(page, 'Rire');
      await expect(shown(zoe, 'laugh')).toBeVisible();
      await expect(page.locator('[data-reaction-kind="applaud"]')).toHaveCount(0);

      await chooseOwn(page, 'Anne Pilote', 'Couper les réactions sur mon écran', 'menuitemcheckbox');
      await react(emile, 'Surprise');
      await expect(shown(page, 'surprise')).toBeVisible();

      // Qui n’anime pas garde son rôle et n’a pas les commandes d’animation.
      await button(emile, 'Émile Relecteur (vous)').press('ArrowUp');
      await expect(ownMenu(emile)).not.toContainText('vous animez');
      await expect(ownMenu(emile).getByRole('menuitemcheckbox', { name: 'Couper les réactions sur mon écran', exact: true })).toBeVisible();
      await expect(ownMenu(emile).getByRole('menuitem', { name: 'Lancer des confettis', exact: true })).toHaveCount(0);
    } finally { await room.close(); }
  });
}
