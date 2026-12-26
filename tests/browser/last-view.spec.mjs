import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseAccountCommand } from './home-support.mjs';
import { grantByApi, registerByApi } from './support.mjs';
import { enterVisit, leaveVisit, newId, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const ink = '#16c482';
const mark = { type: 'sticky', x: 100, y: 100, w: 400, h: 300, color: ink, text: 'Repère' };
const zoom = view => view.locator('.zoom-percent');
const live = view => expect(view.locator('#connection-status')).toContainText('En direct');
const surface = view => view.getByTestId('board-canvas');

/** Relève chaque vue peinte, dès la première : un saut à l’ouverture en laisserait deux. */
const watchPaintedViews = target => target.addInitScript(color => {
  window.paintedViews = [];
  const prototype = CanvasRenderingContext2D.prototype;
  for (const method of ['fill', 'fillRect']) {
    const original = prototype[method];
    prototype[method] = function (...args) {
      const { canvas } = this;
      if (this.fillStyle === color && canvas.dataset?.testid === 'board-canvas' && canvas.clientWidth > 0) {
        const { a, e, f } = this.getTransform();
        const view = [(canvas.width / 2 - e) / a, (canvas.height / 2 - f) / a, a * canvas.clientWidth / canvas.width].map(value => Math.round(value * 100) / 100);
        if (JSON.stringify(window.paintedViews.at(-1)) !== JSON.stringify(view)) window.paintedViews.push(view);
      }
      return original.apply(this, args);
    };
  }
}, ink);
const lastPainted = view => view.evaluate(() => window.paintedViews.at(-1));
async function expectOpenedAt(view, expected) {
  await expect.poll(() => view.evaluate(() => window.paintedViews.length)).toBeGreaterThan(0);
  await expect(button(view, 'Réduire le zoom').or(zoom(view)).first()).toBeVisible();
  const painted = await view.evaluate(() => window.paintedViews);
  for (const [index, value] of expected.entries()) for (const each of painted) expect(Math.abs(each[index] - value)).toBeLessThanOrEqual(index === 2 ? .01 : 1);
}

async function importBoard(page, objects) {
  const created = await page.request.post('/api/boards/import', { data: { name: 'Reprise', objects: objects.map(object => ({ id: randomUUID(), ...object })) } });
  expect(created.status()).toBe(201);
  return (await created.json()).board;
}
async function pan(view, x, y) {
  const box = await surface(view).boundingBox();
  await view.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await view.mouse.wheel(x, y);
}
/** La vue s’est posée : deux relevés espacés sont égaux. */
async function settledView(view) {
  let previous;
  await expect.poll(async () => {
    const shown = JSON.stringify(await lastPainted(view));
    const same = Boolean(shown) && shown === previous;
    previous = shown;
    return same;
  }, { intervals: [250] }).toBe(true);
  return JSON.parse(previous);
}
const home = view => view.evaluate(() => window.history.back());

test.use({ screenshot: 'off' });
test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`a board reopens where it was left, at its first painting, at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await watchPaintedViews(page);
    await registerByApi(page, 'Retour au même endroit');
    const board = await importBoard(page, [mark]);
    await page.goto('/');
    const tile = page.getByRole('button', { name: /Reprise/u }).first();
    await tile.click();
    await live(page);
    await pan(page, 90, 60);
    const left = await settledView(page);
    const opening = await page.evaluate(() => window.paintedViews[0]);
    expect(Math.hypot(left[0] - opening[0], left[1] - opening[1]) + Math.abs(left[2] - opening[2])).toBeGreaterThan(.05);

    // Accueil, puis de nouveau le tableau.
    await home(page);
    await expect(tile).toBeVisible();
    await page.evaluate(() => { window.paintedViews = []; });
    await tile.click();
    await live(page);
    await expectOpenedAt(page, left);
    // Rechargement, puis un autre onglet.
    await page.reload();
    await live(page);
    await expectOpenedAt(page, left);
    const tab = await page.context().newPage();
    await tab.setViewportSize({ width: 1100, height: 700 });
    await watchPaintedViews(tab);
    await tab.goto(`/?board=${board.id}`);
    await live(tab);
    // Le centre reste le même dans une fenêtre d’une autre taille.
    await expectOpenedAt(tab, left);
  });
}

test('an empty place reopens as it was, with the way back to the content', async ({ page }) => {
  await registerByApi(page, 'Endroit vide');
  const board = await importBoard(page, [mark]);
  await page.goto(`/?board=${board.id}`);
  await live(page);
  await zoom(page).click();
  await page.getByRole('menuitemradio', { name: '50 %', exact: true }).or(page.getByRole('menuitemcheckbox', { name: '50 %', exact: true })).click();
  for (let step = 0; step < 4; step++) await pan(page, 900, 0);
  await expect(button(page, 'Cadrer le contenu')).toBeVisible();
  const level = await zoom(page).textContent();
  await page.goto('/');
  await page.goto(`/?board=${board.id}`);
  await live(page);
  await expect(button(page, 'Cadrer le contenu')).toBeVisible();
  await expect(zoom(page)).toHaveText(level);
  await button(page, 'Cadrer le contenu').click();
  await expect(button(page, 'Tout afficher (0)')).toBeVisible();
});

test('a link wins over the last view, which wins over the starting view, and each person keeps their own', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Julie Lectrice');
    await registerByApi(page, 'Alex Propriétaire');
    const far = { ...mark, id: randomUUID(), x: 9000, y: 5000, w: 200, h: 140, text: 'Au loin' };
    const board = await importBoard(page, [mark, far]);
    await grantByApi(page, board.id, email, 'viewer');
    expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 300, y: 250, zoom: .8 } })).ok()).toBe(true);
    for (const view of [page, reader]) await watchPaintedViews(view);

    await page.goto(`/?board=${board.id}`);
    await live(page);
    await expectOpenedAt(page, [300, 250, .8]);
    await pan(page, 80, 40);
    const left = await settledView(page);
    // La lectrice arrive pour la première fois : la vue de départ, pas celle du propriétaire.
    await reader.goto(`/?board=${board.id}`);
    await live(reader);
    await expectOpenedAt(reader, [300, 250, .8]);
    // Sans avoir rien déplacé, elle retrouve la vue de départ du moment.
    expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 280, y: 260, zoom: .9 } })).ok()).toBe(true);
    await reader.reload();
    await live(reader);
    await expectOpenedAt(reader, [280, 260, .9]);

    await page.reload();
    await live(page);
    await expectOpenedAt(page, left);
    await page.goto('/');
    await page.goto(`/?board=${board.id}#object=${far.id}`);
    await live(page);
    const linked = await settledView(page);
    expect(Math.abs(linked[0] - 9100)).toBeLessThan(700);
    // On a quitté le tableau à l’objet du lien : c’est là qu’il se rouvre.
    await page.goto('/');
    await page.goto(`/?board=${board.id}`);
    await live(page);
    await expectOpenedAt(page, linked);
  } finally { await context.close(); }
});

test('a presentation does not replace the place that was left', async ({ page }) => {
  await watchPaintedViews(page);
  await registerByApi(page, 'Présentation');
  const board = await importBoard(page, [mark, { type: 'frame', x: 3000, y: 100, w: 800, h: 450, text: 'Étape', color: '#ffffff' }]);
  await page.goto(`/?board=${board.id}`);
  await live(page);
  await zoom(page).click();
  await page.getByRole('menuitemradio', { name: '50 %', exact: true }).or(page.getByRole('menuitemcheckbox', { name: '50 %', exact: true })).click();
  await pan(page, -200, 0);
  await expect(zoom(page)).toHaveText('50%');
  const left = await settledView(page);
  await button(page, 'Présenter').click();
  await expect(page.locator('.presentation')).toBeVisible();
  await page.waitForTimeout(500);
  await page.goto(`/?board=${board.id}`);
  await live(page);
  await expectOpenedAt(page, left);
});

test('leaving the account erases its last views from the browser', async ({ page }) => {
  await registerByApi(page, 'Départ');
  const board = await importBoard(page, [mark]);
  await page.goto(`/?board=${board.id}`);
  await live(page);
  await pan(page, 200, 100);
  const kept = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('canevif:last-views:')).length);
  await expect.poll(kept).toBe(1);
  // Le même tableau reste ouvert, et bouge encore, dans un autre onglet : il ne doit rien réécrire.
  const other = await page.context().newPage();
  await other.goto(`/?board=${board.id}`);
  await live(other);
  await page.goto('/');
  await chooseAccountCommand(page, 'Se déconnecter');
  await expect(button(page, 'Se connecter').first()).toBeVisible();
  await other.mouse.move(400, 300);
  await other.mouse.wheel(0, 120);
  await other.waitForTimeout(600);
  await other.close();
  expect(await kept()).toBe(0);
});

test('a board opened in another tab writes no view after the account is left, even when nothing had been kept yet', async ({ page }) => {
  await registerByApi(page, 'Départ sans vue');
  const board = await importBoard(page, [mark]);
  const other = await page.context().newPage();
  // La fin de la session arrive plus tard dans cet onglet, comme sur une liaison lente : il se croit encore connecté.
  let left = false;
  await other.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(wire => { if (!left) socket.send(wire); });
    server.onClose((code, reason) => { if (!left) void socket.close({ code, reason }); });
  });
  await other.goto(`/?board=${board.id}`);
  await live(other);
  await page.goto('/');
  left = true;
  await chooseAccountCommand(page, 'Se déconnecter');
  await expect(button(page, 'Se connecter').first()).toBeVisible();
  await other.mouse.move(400, 300);
  await other.mouse.wheel(0, 120);
  await other.waitForTimeout(600);
  await other.close();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('canevif:last-views:')))).toEqual([]);
});

for (const [size, context] of [['1440', { viewport: { width: 1440, height: 900 } }], ['390', phoneContext]]) {
  test(`a visitor returns to the same place after reloading, until they leave, at ${size} px`, async ({ browser, browserName }) => {
    test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
    const board = await visitorBoard(browser, { objects: [{ ...mark, id: newId() }] });
    try {
      const { address } = await board.link();
      const guest = await board.open(browserName === 'firefox' ? { viewport: context.viewport } : context);
      await watchPaintedViews(guest);
      await enterVisit(guest, address, { name: 'Ana' });
      await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
      await surface(guest).focus();
      await guest.keyboard.press('Shift+ArrowRight');
      const left = await settledView(guest);
      await guest.reload();
      await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
      await expectOpenedAt(guest, left);
      await leaveVisit(guest);
      await expect.poll(() => guest.evaluate(() => sessionStorage.getItem('canevif-visiteur-vues'))).toBeNull();
    } finally { await board.close(); }
  });
}
