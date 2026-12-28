import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { answer, button, card, message, panel, pin, viewport, workshop } from './comment-support.mjs';

const status = (view, text) => view.getByRole('status').filter({ hasText: text });
const avatar = (view, name) => view.locator('.board-presence').getByRole('button', { name: new RegExp(`^${name}`, 'u') });
const ownMenu = view => view.getByRole('menu', { name: 'Vos options de présence', exact: true });
const editor = view => view.locator('.canevif-canvas__editor');
const live = view => expect(view.locator('#connection-status')).toContainText('En direct');

/** Le tableau de Camille, ouvert aussi par Alex dans son propre navigateur. */
async function together({ page, browser, baseURL }, run, { extra, ...options } = {}) {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce', locale: 'fr-FR', ...options });
  try {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const other = await context.newPage();
    await run({ page, other, context, room: await workshop(page, [{ view: other, name: 'Alex Nguyen', role: 'editor' }], extra) });
  } finally { await context.close(); }
}

async function rename(view, name) {
  const { user } = await (await view.request.get('/api/auth/me')).json();
  const answered = await view.request.patch('/api/auth/profile', { data: { name }, headers: { 'X-Canevif-Account': user.id } });
  expect(answered.status()).toBe(200);
}

test('D12 · deux réponses croisées ont le même ordre sur les deux pages', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ other, room }) => {
    const root = await room.post(page, { text: 'Quel jour ?', objectId: room.note.id });
    let holding = false;
    const held = [];
    await page.routeWebSocket(/\/live/u, client => {
      const server = client.connectToServer();
      server.onMessage(data => { if (holding && String(data).includes('"type":"comment"')) held.push(() => client.send(data)); else client.send(data); });
    });
    await room.open(page, other);
    for (const view of [page, other]) await pin(view, root).click();
    holding = true;
    await room.post(other, { text: 'Lundi', parentId: root.id });
    await answer(card(page)).fill('Mardi');
    await answer(card(page)).press('Enter');
    await expect(message(card(page), 'Mardi')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    holding = false;
    for (const send of held) send();
    for (const view of [page, other]) {
      await expect(card(view)).toContainText('Mardi');
      await expect(card(view)).toHaveText(/Quel jour \?.*Lundi.*Mardi/su);
    }
  });
});

test('D18 · un fil lu dans un onglet l’est aussi dans l’autre', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ other, room }) => {
    const second = await page.context().newPage();
    await room.open(page, second);
    const root = await room.post(other, { text: 'À lire', objectId: room.note.id });
    await button(second, 'Commentaires').click();
    const unread = panel(second).locator('.comment-thread__unread');
    await expect(unread).toBeVisible();
    await page.bringToFront();
    await pin(page, root).click();
    await expect(card(page)).toBeVisible();
    await expect(unread).toHaveCount(0);
  });
});

test('D19 · un compte renommé signe aussitôt ses commentaires de son nouveau nom', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ other, room }) => {
    const root = await room.post(other, { text: 'Bonjour', objectId: room.note.id });
    await room.open(page, other);
    await pin(page, root).click();
    await expect(card(page)).toContainText('Alex Nguyen');
    await rename(other, 'Alex Renommé');
    await expect(card(page).locator('.comment-messages, .comment-message__head, strong').filter({ hasText: 'Alex Renommé' }).first()).toBeVisible();
  });
});

test('D11 · le bandeau de suivi porte le nouveau nom', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ other, room }) => {
    await room.open(page, other);
    await avatar(page, 'Alex Nguyen').click();
    await expect(status(page, 'Vous suivez Alex Nguyen')).toBeVisible();
    await rename(other, 'Alex Renommé');
    await expect(status(page, 'Vous suivez Alex Renommé')).toBeVisible();
  });
});

test('D9 · proposer sa propre vue efface la proposition reçue', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ other, room }) => {
    await room.open(page, other);
    await avatar(other, 'Alex Nguyen').click();
    await ownMenu(other).getByRole('menuitem', { name: 'Demander à être suivi', exact: true }).click();
    await expect(status(page, 'Alex Nguyen vous propose de suivre sa vue.')).toBeVisible();
    await avatar(page, 'Camille Martin').click();
    await ownMenu(page).getByRole('menuitem', { name: 'Demander à être suivi', exact: true }).click();
    await status(other, 'Camille Martin vous propose de suivre sa vue.').locator('..').getByRole('button', { name: 'Suivre', exact: true }).click();
    await expect(status(other, 'Vous suivez Camille Martin')).toBeVisible();
    await expect(status(page, 'vous propose de suivre')).toHaveCount(0);
  });
});

test('K22 · rassembler reste possible juste après avoir demandé à être suivi', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ other, room }) => {
    await room.open(page, other);
    for (const name of ['Demander à être suivi', 'Rassembler les participants ici']) {
      await avatar(page, 'Camille Martin').click();
      await ownMenu(page).getByRole('menuitem', { name, exact: true }).click();
    }
    await expect(status(other, 'Vous suivez Camille Martin')).toBeVisible({ timeout: 3000 });
  });
});

test('K37 · au doigt, un avatar ouvre son menu sans suivre', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ other, room }) => {
    await room.open(page, other);
    await avatar(other, 'Camille Martin').tap();
    const menu = other.getByRole('menu', { name: /^Options pour Camille Martin/u });
    await expect(menu.getByRole('menuitem', { name: 'Suivre Camille Martin', exact: true })).toBeVisible();
    await expect(status(other, 'Vous suivez')).toHaveCount(0);
    await menu.getByRole('menuitem', { name: 'Suivre Camille Martin', exact: true }).tap();
    await expect(status(other, 'Vous suivez Camille Martin')).toBeVisible();
  }, { hasTouch: true });
});

test('D29 · un fil supprimé, ouvert par son lien, ne propose pas d’y répondre', async ({ page }) => {
  const room = await workshop(page);
  const root = await room.post(page, { text: 'À retirer', objectId: room.note.id });
  expect((await page.request.delete(`${room.path}/comments/${root.id}?expectedVersion=0`)).ok()).toBe(true);
  await page.goto(`/?board=${room.id}#comment=${root.id}`);
  await live(page);
  const thread = panel(page).locator('.comment-thread');
  await expect(thread).toContainText('Commentaire supprimé');
  await expect(button(thread, 'Répondre')).toHaveCount(0);
  await expect(answer(thread)).toHaveCount(0);
});

test('D15 · « Activité » reste dépliée quand elle s’actualise', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ other, room }) => {
    const root = await room.post(page, { text: 'Fil suivi', objectId: room.note.id });
    expect((await page.request.put(`${room.path}/comment-follows/${root.id}`)).ok()).toBe(true);
    for (let index = 0; index < 34; index++) await room.post(other, { text: `Réponse ${index}`, parentId: root.id });
    await page.goto('/');
    await page.getByRole('button', { name: /^Activité/u }).click();
    const inbox = page.getByRole('dialog', { name: 'Activité' });
    const rows = inbox.getByRole('button', { name: /a répondu à un fil que vous suivez/u });
    await expect(rows).toHaveCount(30);
    await button(inbox, 'Afficher la suite').click();
    await expect(rows).toHaveCount(34);
    const again = () => page.waitForResponse(response => response.url().includes('/api/notifications?'), { timeout: 40_000 });
    await Promise.all([again(), page.evaluate(() => window.dispatchEvent(new Event('focus')))]);
    await again();
    await expect(rows).toHaveCount(34);
  });
});

test('D10 · deux onglets du même compte : le message parle d’un autre onglet, pas d’une autre personne', async ({ page }) => {
  await page.setViewportSize(viewport);
  const room = await workshop(page);
  const second = await page.context().newPage();
  await second.setViewportSize(viewport);
  await room.open(page, second);
  const write = async (view, words) => {
    await view.bringToFront();
    const box = await view.getByTestId('board-canvas').boundingBox();
    await view.mouse.dblclick(box.x + box.width / 2 - 250, box.y + box.height / 2 - 125);
    await expect(editor(view)).toBeFocused();
    await view.keyboard.press('ControlOrMeta+End');
    await view.keyboard.type(words);
  };
  const finish = async view => {
    await view.bringToFront();
    const box = await view.getByTestId('board-canvas').boundingBox();
    await view.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 260);
    await expect(editor(view)).toHaveCount(0);
  };
  const text = async () => (await (await page.request.get(room.path)).json()).objects.find(({ id }) => id === room.note.id).text;
  await write(page, ' un');
  await write(second, ' deux');
  await finish(second);
  await expect.poll(text).toBe('Préparer l’accueil deux');
  await finish(page);
  await expect.poll(text).toBe('Préparer l’accueil deux un');
  await expect(page.getByText('Vous écriviez aussi ici dans un autre onglet : vos deux textes sont réunis.')).toBeVisible();
});

test('D28 · après la fenêtre des textes rendus, la saisie retrouvée a le clavier', async ({ page, context }) => {
  await page.setViewportSize(viewport);
  page.on('dialog', dialog => dialog.accept());
  const beside = { id: randomUUID(), type: 'sticky', text: 'Voisin', x: -100, y: -190, w: 160, h: 130 };
  const room = await workshop(page, [], [beside]);
  const second = await page.context().newPage();
  await second.setViewportSize(viewport);
  second.on('dialog', dialog => dialog.accept());
  await room.open(page, second);
  for (const [view, x, words] of [[page, -250, ' interrompu'], [second, -20, ' repris']]) {
    await view.bringToFront();
    const box = await view.getByTestId('board-canvas').boundingBox();
    await view.mouse.dblclick(box.x + box.width / 2 + x, box.y + box.height / 2 - 125);
    await expect(editor(view)).toBeFocused();
    await view.keyboard.press('ControlOrMeta+End');
    await view.keyboard.type(words);
    await view.waitForTimeout(500);
  }
  await page.close({ runBeforeUnload: false });
  await second.close({ runBeforeUnload: false });
  const back = await context.newPage();
  await back.setViewportSize(viewport);
  await back.goto(`/?board=${room.id}`);
  await live(back);
  const given = back.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
  await expect(given.getByRole('textbox')).toHaveValue('Préparer l’accueil interrompu');
  await given.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await expect(editor(back)).toBeFocused();
  await back.keyboard.type('!');
  await expect(editor(back)).toContainText('repris!');
});
