import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { enterVisit, visitorBoard, visitorCertificates, visitorTool } from './visitor-board.mjs';

/** Vu à la main : après « Commentaires » ou un menu refermé, Ctrl+A surlignait les textes de l’interface et Ctrl+E ne faisait rien. */
const button = (page, name) => page.getByRole('button', { name, exact: true });
const highlighted = page => page.evaluate(() => getSelection().toString());
const notes = () => ['Un', 'Deux'].map((text, index) => ({ id: randomUUID(), type: 'sticky', text, x: index * 220 - 200, y: 0, w: 160, h: 160, color: '#fff1a5' }));
const several = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });

async function openBoard(page) {
  await registerByApi(page, 'Anne Raccourci');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Raccourcis', objects: notes() } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

test('Ctrl+A and Ctrl+E still act on the board after a panel or a menu took the keyboard', async ({ page }) => {
  await openBoard(page);
  await button(page, 'Commentaires').click();
  await expect(page.getByRole('heading', { name: 'Commentaires', exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(several(page)).toBeVisible();
  expect(await highlighted(page)).toBe('');
  await page.keyboard.press('Escape');
  await expect(several(page)).toHaveCount(0);

  // La liste des personnes retient d’autres raccourcis, pas celui-ci.
  await button(page, 'Personnes').click();
  await expect(page.getByRole('heading', { name: 'Personnes', exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(several(page)).toBeVisible();
  expect(await highlighted(page)).toBe('');
  await page.keyboard.press('Escape');
  await expect(several(page)).toHaveCount(0);

  await button(page, 'Animer').click();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Animer')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(several(page)).toBeVisible();
  expect(await highlighted(page)).toBe('');

  await page.getByTestId('board-canvas').focus();
  await page.keyboard.press('Escape');
  await expect(several(page)).toHaveCount(0);
  await button(page, 'Animer').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.getByRole('dialog', { name: 'Exporter', exact: true })).toBeVisible();
  // Dans une fenêtre, le raccourci ne touche plus au tableau.
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Exporter', exact: true })).toHaveCount(0);
  await expect(several(page)).toHaveCount(0);
});

test('in a field, Ctrl+A keeps selecting the text of that field', async ({ page }) => {
  await openBoard(page);
  await button(page, 'Commentaires').click();
  const field = page.getByPlaceholder('Écrivez un commentaire…');
  await field.fill('Bonjour');
  await field.press('ControlOrMeta+a');
  await page.keyboard.type('Bonsoir');
  await expect(field).toHaveValue('Bonsoir');
  await expect(several(page)).toHaveCount(0);
});

test('a guest’s Ctrl+A acts on the board after the list of people was opened', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const board = await visitorBoard(browser, { objects: notes() });
  try {
    const guest = await board.open();
    await enterVisit(guest, (await board.link()).address);
    await expect(visitorTool(guest, 'sticky')).toBeEnabled();
    await button(guest, 'Personnes').click();
    await guest.keyboard.press('ControlOrMeta+a');
    await expect(several(guest)).toBeVisible();
    expect(await highlighted(guest)).toBe('');
  } finally { await board.close(); }
});
