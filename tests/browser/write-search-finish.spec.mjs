import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, armTool, grantByApi, openAtStartView, openBoardSearch, openFacilitation, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = page => page.locator('.canevif-canvas__editor:not([data-testid="canvas-next-field"])');
const field = page => page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });

async function board(page, objects) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Camille Martin');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Atelier', objects } })).json();
  await openAtStartView(page, id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = await page.getByTestId('board-canvas').boundingBox();
  return { id, at: (x, y) => [canvas.x + canvas.width / 2 + x, canvas.y + canvas.height / 2 + y],
    texts: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(({ text }) => text).sort() };
}
const text = (value, x, y, w = 200) => ({ id: randomUUID(), type: 'text', text: value, x, y, w, h: 40 });

test('C56 · écrire dans un objet en partie sous un volet le ramène à la vue', async ({ page }) => {
  // Le bloc commence à gauche du volet et finit dessous.
  const { at } = await board(page, [text('Fin de phrase', 280, -20, 400)]);
  const panel = await openBoardSearch(page);
  const { x: edge } = await panel.boundingBox();
  await expect.poll(async () => at(280, 0)[0] < edge && at(680, 0)[0] > edge).toBe(true);
  await page.mouse.dblclick(...at(310, 0));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' visible');
  await expect.poll(async () => { const box = await editor(page).boundingBox(); return box.x + box.width; }).toBeLessThanOrEqual(edge);
});

test('C59 · un bloc de texte vidé, ou posé sans rien écrire, ne reste pas invisible', async ({ page }) => {
  const { at, texts } = await board(page, [text('Bonjour', -300, -100)]);
  await page.mouse.dblclick(...at(-280, -85));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual([]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(texts).toEqual(['Bonjour']);
  await armTool(page, 't');
  await page.mouse.click(...at(100, 150));
  await expect(editor(page)).toBeFocused();
  await expect.poll(texts).toEqual(['', 'Bonjour']);
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Bonjour']);
  // Rien n’a été écrit : « Annuler » ne ramène pas un bloc invisible.
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeDisabled();
});

test('C59 · « Tout remplacer » par rien retire les textes vidés, et s’annule d’un geste', async ({ page }) => {
  const { texts } = await board(page, [text('Brouillon', -300, -100), text('Brouillon final', -300, 60)]);
  const panel = await openBoardSearch(page);
  await field(page).fill('Brouillon');
  await button(panel, 'Remplacer du texte').click();
  await button(panel, 'Tout remplacer').click();
  await expect.poll(texts).toEqual([' final']);
  await expect(page.getByText('Un texte vidé a été retiré.', { exact: false })).toBeVisible();
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(texts).toEqual(['Brouillon', 'Brouillon final']);
});

test('C57 · en mode privé, la recherche trouve ses propres notes', async ({ page, context }) => {
  await acknowledgePrivateMode(context);
  const { at } = await board(page, [text('Commun', -300, -100)]);
  await openFacilitation(page, 'Mode privé');
  await button(page, 'Lancer le mode privé').click();
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  await page.mouse.dblclick(...at(60, 180));
  await page.keyboard.type('Idée secrète');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: /^Mon post-it privé/u })).toContainText('Idée secrète');
  const panel = await openBoardSearch(page);
  await field(page).fill('secrete');
  await expect(panel.getByText('1 résultat dans vos objets privés', { exact: true })).toBeVisible();
  const own = panel.getByRole('list', { name: 'Vos objets privés', exact: true });
  await expect(own.getByRole('listitem')).toHaveCount(1);
  await own.getByRole('button').first().click();
  await expect(own.getByRole('button').first()).toHaveClass(/is-selected/u);
  await field(page).fill('absente');
  await expect(panel.getByText('Aucun objet correspondant.', { exact: true })).toBeVisible();
});

test('C59 · vider un texte n’emporte jamais ce qu’une autre personne vient d’y écrire', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    // Camille ne reçoit pas encore ce qu’écrit Alex : seul le serveur peut refuser le retrait.
    let holding = false;
    const held = [];
    await page.routeWebSocket(/\/live/u, client => {
      const server = client.connectToServer();
      server.onMessage(data => { if (holding) held.push({ said: String(data), send: () => client.send(data) }); else client.send(data); });
    });
    const { id, at, texts } = await board(page, [text('Bonjour', -300, -100)]);
    const other = await context.newPage();
    await grantByApi(page, id, await registerByApi(other, 'Alex Nguyen'), 'editor');
    await openAtStartView(other, id, undefined, page);
    await expect(other.locator('#connection-status')).toContainText('En direct');
    holding = true;
    await other.mouse.dblclick(...at(-280, -85));
    await other.keyboard.press('End');
    await other.keyboard.type(' à tous');
    await other.keyboard.press('Escape');
    await expect.poll(texts).toEqual(['Bonjour à tous']);
    await page.mouse.dblclick(...at(-280, -85));
    await expect(editor(page)).toHaveValue('Bonjour');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');
    await expect.poll(() => held.some(({ said }) => said.includes('object_changed'))).toBe(true);
    holding = false;
    for (const { send } of held.splice(0)) send();
    await expect(page.getByText('Cet objet a changé depuis votre geste : il reste tel quel.', { exact: false })).toBeVisible();
    await expect.poll(texts).toEqual(['Bonjour à tous']);
  } finally { await context.close(); }
});
