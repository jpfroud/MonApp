import { expect, test } from '@playwright/test';
import { certificates, secureApp } from './secure-app.mjs';
import { createBoardByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test.use({ trace: 'off', screenshot: 'off', serviceWorkers: 'block' });

async function openList(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('#share-board').click();
  const dialog = page.getByRole('dialog', { name: /^Partager « /u });
  await button(dialog, 'Réglages avancés').click();
  await dialog.getByRole('tab', { name: 'Invitations', exact: true }).click();
  return { dialog, list: dialog.getByRole('region', { name: 'Inviter une liste', exact: true }) };
}
const choose = (list, text) => list.locator('input[type="file"]').setInputFiles({ name: 'equipe.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });

test('a list shows what it will do before anything leaves, then the answer of each address', async ({ browser, page }) => {
  await registerByApi(page, 'Gaël Propriété');
  const context = await browser.newContext();
  const email = await registerByApi(await context.newPage(), 'Inès Terrain');
  const boardId = await createBoardByApi(page, 'Atelier');
  const { list } = await openList(page, boardId);
  await choose(list, `Adresse\n${email}\ninconnu@example.test\nfaux\n${email}\n`);
  await expect(list.getByText('2 adresses à inviter · 2 lignes écartées')).toBeVisible();
  await expect(list.getByText('Ligne 4 écartée : adresse incomplète')).toBeVisible();
  await expect(list.getByText('Ligne 5 écartée : déjà dans la liste')).toBeVisible();
  const members = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).members.map(({ role }) => role).sort();
  expect(await members()).toEqual(['owner']);

  await list.getByRole('combobox', { name: 'Droit de la liste', exact: true }).selectOption('commenter');
  await button(list, 'Inviter 2 personnes').click();
  await expect(list.getByText('1 personne a maintenant accès · 1 adresse refusée')).toBeVisible();
  await expect(list.getByText('Refusée : Aucun compte accessible ne correspond à cette adresse.')).toBeVisible();
  expect(await members()).toEqual(['commenter', 'owner']);
  await choose(list, '\n\n');
  await expect(list.getByRole('alert')).toHaveText('Ce fichier ne contient aucune adresse.');
  await context.close();
});

test('on a secure instance each address of the list gets its own link, and an interrupted list resumes', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  await secureApp(browser, 2, async ([owner, guest]) => {
    await Promise.all([registerByApi(owner, 'Gaël Propriété'), registerByApi(guest, 'Inès Terrain')]);
    await owner.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { async writeText(text) { window.copiedLink = text; } } }));
    const boardId = await createBoardByApi(owner, 'Atelier');
    const { list } = await openList(owner, boardId);
    let sent = 0;
    await owner.route('**/invite', async route => {
      if (route.request().method() === 'POST' && ++sent === 2) await route.fulfill({ status: 429, json: { code: 'rate_limited', message: 'Trop de requêtes. Réessayez dans une minute.' } });
      else await route.continue();
    });
    await choose(list, 'a@example.test\nb@example.test\nc@example.test');
    await button(list, 'Inviter 3 personnes').click();
    await expect(list.getByRole('alert')).toContainText('L’envoi s’est arrêté à b@example.test');
    await button(list, 'Inviter 2 personnes').click();
    await expect(list.getByText('3 liens prêts, à envoyer vous-même')).toBeVisible();
    await expect(list.getByRole('alert')).toHaveCount(0);
    await button(list, 'Copier les adresses et leurs liens').click();
    const rows = (await owner.evaluate(() => window.copiedLink)).split('\n').map(row => row.split('\t'));
    expect(rows.map(([address]) => address)).toEqual(['a@example.test', 'b@example.test', 'c@example.test']);
    expect(new Set(rows.map(([, link]) => link)).size).toBe(3);
    await guest.goto(rows[1][1]);
    await expect(guest.locator('#connection-status')).toContainText('En direct');
  });
});
